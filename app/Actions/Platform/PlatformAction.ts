import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import process from 'node:process'
import { currentUser, projectReadAccess, projectTriageAccess } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { randomId } from '../../Errors/fingerprint'
import { isAlertTriggerType, validateAlertActionUrl } from '../../Errors/alert-rules'
import { findSuspectCommitsForStack, type RegisteredCommit } from '../../Releases/registry'
import { isTrackerProvider, parseTrackerWebhook, type TrackerProvider, verifyTrackerWebhookSignature } from '../../Integrations/trackers'
import { recordIssueActivity } from '../../Errors/workflow'
import { checkInput } from '../../Support/action-input'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export type PlatformOperation =
  | 'alert-rules.list'
  | 'alert-rules.create'
  | 'alert-rules.update'
  | 'alert-rules.delete'
  | 'alert-deliveries.list'
  | 'releases.register'
  | 'releases.commits'
  | 'releases.deploys'
  | 'releases.registry'
  | 'issues.suspect-commits'
  | 'links.list'
  | 'links.create'
  | 'links.delete'
  | 'webhooks.tracker'

export async function handlePlatform(request: any, op: PlatformOperation): Promise<Response> {
  if (op === 'alert-rules.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe('SELECT * FROM alert_rules WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100', [projectId])
    return json({ rules: rows ?? [] })
  }

  if (op === 'alert-rules.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    const name = String(body.name ?? '').trim().slice(0, 160)
    const triggerType = body.trigger_type ?? body.triggerType
    if (!name || !isAlertTriggerType(triggerType))
      return json({ error: 'name and valid trigger_type are required' }, 400)
    const actions = Array.isArray(body.actions) ? body.actions.slice(0, 10) : []
    for (const a of actions) {
      if (a && (a.type === 'webhook' || a.type === 'slack' || a.type === 'discord')) {
        const check = validateAlertActionUrl(String(a.target ?? ''))
        if (!check.ok)
          return json({ error: check.error }, 400)
      }
    }
    const id = randomId()
    await db.unsafe(
      `INSERT INTO alert_rules (id, project_id, name, enabled, trigger_type, threshold_count, window_minutes, environment, level, tag_filter, cooldown_minutes, actions_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        projectId,
        name,
        body.enabled !== false,
        triggerType,
        Math.max(1, Number(body.threshold_count ?? body.thresholdCount ?? 1) || 1),
        Math.max(1, Math.min(1440, Math.floor(Number(body.window_minutes ?? body.windowMinutes ?? 5)) || 5)),
        body.environment ? String(body.environment).trim().slice(0, 64) : null,
        body.level ? String(body.level).trim().slice(0, 32) : null,
        body.tag_filter ? String(body.tag_filter).trim().slice(0, 160) : null,
        Math.max(0, Math.min(10_080, Math.floor(Number(body.cooldown_minutes ?? body.cooldownMinutes ?? 30)) || 30)),
        JSON.stringify(actions),
      ],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'alert-rules.update') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const ruleId = String(request.params?.ruleId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    if (typeof body.enabled === 'boolean')
      await db.unsafe('UPDATE alert_rules SET enabled = $1 WHERE id = $2 AND project_id = $3', [body.enabled, ruleId, projectId])
    return json({ ok: true })
  }

  if (op === 'alert-rules.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const ruleId = String(request.params?.ruleId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM alert_rules WHERE id = $1 AND project_id = $2', [ruleId, projectId])
    return json({ ok: true })
  }

  if (op === 'alert-deliveries.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe('SELECT * FROM alert_deliveries WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100', [projectId])
    return json({ deliveries: rows ?? [] })
  }

  if (op === 'releases.registry') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const [releases, deploys] = await Promise.all([
      db.unsafe('SELECT * FROM releases WHERE project_id = $1 ORDER BY date_released DESC LIMIT 50', [projectId]),
      db.unsafe('SELECT * FROM release_deploys WHERE project_id = $1 ORDER BY finished_at DESC LIMIT 50', [projectId]),
    ])
    return json({ releases: releases ?? [], deploys: deploys ?? [] })
  }

  if (op === 'releases.register') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    const version = String(body.version ?? '').trim().slice(0, 128)
    if (!version)
      return json({ error: 'version is required' }, 400)
    const id = randomId()
    const row = (await db.unsafe(
      `INSERT INTO releases (id, project_id, version, ref, url, date_released)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()))
       ON CONFLICT (project_id, version) DO UPDATE SET
         ref = COALESCE(EXCLUDED.ref, releases.ref),
         url = COALESCE(EXCLUDED.url, releases.url)
       RETURNING *`,
      [id, projectId, version, body.ref ?? null, body.url ?? null, body.date_released ?? null],
    ))?.[0]

    const releaseId = String(row?.id ?? id)
    if (Array.isArray(body.commits)) {
      for (const c of body.commits.slice(0, 200)) {
        const sha = String(c?.sha ?? c?.id ?? '').trim().slice(0, 64)
        const message = String(c?.message ?? '').trim().slice(0, 1000)
        if (!sha || !message)
          continue
        await db.unsafe(
          `INSERT INTO release_commits (id, release_id, project_id, sha, author_name, author_email, message, files_json, committed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()))`,
          [
            randomId(),
            releaseId,
            projectId,
            sha,
            c.author_name ?? c.author ?? null,
            c.author_email ?? null,
            message,
            JSON.stringify(Array.isArray(c.files) ? c.files.slice(0, 200) : []),
            c.committed_at ?? c.timestamp ?? null,
          ],
        )
      }
    }
    return json({ ok: true, release: row }, 201)
  }

  if (op === 'releases.commits') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const version = decodeURIComponent(String(request.params?.version ?? ''))
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rel = (await db.unsafe('SELECT id FROM releases WHERE project_id = $1 AND version = $2 LIMIT 1', [projectId, version]))?.[0]
    if (!rel)
      return json({ error: 'release not found' }, 404)
    const list = Array.isArray(request.jsonBody?.commits) ? request.jsonBody.commits : []
    let inserted = 0
    for (const c of list.slice(0, 200)) {
      const sha = String(c?.sha ?? c?.id ?? '').trim().slice(0, 64)
      const message = String(c?.message ?? '').trim().slice(0, 1000)
      if (!sha || !message)
        continue
      await db.unsafe(
        `INSERT INTO release_commits (id, release_id, project_id, sha, author_name, author_email, message, files_json, committed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, NOW()))`,
        [
          randomId(),
          String(rel.id),
          projectId,
          sha,
          c.author_name ?? c.author ?? null,
          c.author_email ?? null,
          message,
          JSON.stringify(Array.isArray(c.files) ? c.files.slice(0, 200) : []),
          c.committed_at ?? c.timestamp ?? null,
        ],
      )
      inserted++
    }
    return json({ ok: true, inserted }, 201)
  }

  if (op === 'releases.deploys') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const version = decodeURIComponent(String(request.params?.version ?? ''))
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rel = (await db.unsafe('SELECT id FROM releases WHERE project_id = $1 AND version = $2 LIMIT 1', [projectId, version]))?.[0]
    if (!rel)
      return json({ error: 'release not found' }, 404)
    const body = request.jsonBody ?? {}
    const env = String(body.environment ?? 'production').trim().slice(0, 64) || 'production'
    const id = randomId()
    await db.unsafe(
      `INSERT INTO release_deploys (id, release_id, project_id, environment, name, url, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()), COALESCE($8::timestamptz, NOW()))`,
      [id, String(rel.id), projectId, env, body.name ?? null, body.url ?? null, body.started_at ?? null, body.finished_at ?? null],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'issues.suspect-commits') {
    const issueId = String(request.params?.issueId ?? '')
    const issue = (await db.unsafe('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
    const access = await projectReadAccess(request, issue ? String(issue.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    if (!issue)
      return json({ error: 'not found' }, 404)
    const [latest, commitRows] = await Promise.all([
      db.unsafe('SELECT stack, release FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 1', [issueId]),
      db.unsafe(
        `SELECT rc.sha, rc.author_name, rc.author_email, rc.message, rc.files_json, rc.committed_at, r.version AS release_version
           FROM release_commits rc
           LEFT JOIN releases r ON r.id = rc.release_id
          WHERE rc.project_id = $1
          ORDER BY rc.committed_at DESC LIMIT 200`,
        [String(issue.project_id)],
      ),
    ])
    const commits: RegisteredCommit[] = (commitRows ?? []).map((r: any) => ({
      sha: String(r.sha),
      authorName: String(r.author_name ?? 'Unknown'),
      authorEmail: r.author_email ?? null,
      message: String(r.message ?? ''),
      files: Array.isArray(r.files_json) ? r.files_json : (typeof r.files_json === 'string' ? (() => { try { return JSON.parse(r.files_json) } catch { return [] } })() : []),
      committedAt: r.committed_at ? String(r.committed_at) : null,
      releaseVersion: r.release_version ?? null,
    }))
    const matches = findSuspectCommitsForStack(commits, latest?.[0]?.stack, issue.culprit)
    return json({ suspect_commits: matches })
  }

  if (op === 'links.list') {
    const issueId = String(request.params?.issueId ?? '')
    const issue = (await db.unsafe('SELECT project_id FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
    const access = await projectReadAccess(request, issue ? String(issue.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe('SELECT * FROM issue_external_links WHERE issue_id = $1 ORDER BY created_at DESC', [issueId])
    return json({ links: rows ?? [] })
  }

  if (op === 'links.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const issue = (await db.unsafe('SELECT id, project_id, title FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
    const access = await projectTriageAccess(request, issue ? String(issue.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    if (!issue)
      return json({ error: 'not found' }, 404)
    const body = request.jsonBody ?? {}
    const tracker = await checkInput<{ provider: TrackerProvider }>({ provider: body.provider }, { provider: 'TrackerProvider' })
    if (!tracker.ok)
      return json({ error: tracker.message }, 400)
    const externalId = String(body.external_id ?? body.externalId ?? '').trim().slice(0, 128)
    if (!externalId)
      return json({ error: 'external_id is required' }, 400)
    const id = randomId()
    const user = await currentUser(request)
    await db.unsafe(
      `INSERT INTO issue_external_links (id, issue_id, project_id, provider, external_id, external_key, external_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, issueId, String(issue.project_id), tracker.value.provider, externalId, body.external_key ?? null, body.external_url ?? null, String(body.status ?? 'open').slice(0, 32)],
    )
    await recordIssueActivity({
      issueId,
      projectId: String(issue.project_id),
      actorId: user?.id ? Number(user.id) : null,
      actorEmail: user?.email ?? null,
      type: 'linked_tracker',
      data: { provider: tracker.value.provider, external_id: externalId, external_url: body.external_url ?? null },
    })
    return json({ ok: true, id }, 201)
  }

  if (op === 'links.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const linkId = String(request.params?.linkId ?? '')
    const issue = (await db.unsafe('SELECT project_id FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
    const access = await projectTriageAccess(request, issue ? String(issue.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM issue_external_links WHERE id = $1 AND issue_id = $2', [linkId, issueId])
    return json({ ok: true })
  }

  if (op === 'webhooks.tracker') {
    const provider = String(request.params?.provider ?? '').toLowerCase()
    if (!isTrackerProvider(provider))
      return json({ error: 'unknown tracker provider' }, 404)
    const secret = process.env[`BUGHQ_${provider.toUpperCase()}_WEBHOOK_SECRET`] || process.env.BUGHQ_TRACKER_WEBHOOK_SECRET || ''
    const rawBody = typeof request.text === 'function' ? await request.text() : JSON.stringify(request.jsonBody ?? {})
    if (secret) {
      const sigHeader = provider === 'github'
        ? request.headers?.get?.('x-hub-signature-256')
        : request.headers?.get?.('linear-signature') ?? request.headers?.get?.('x-bughq-signature')
      if (!verifyTrackerWebhookSignature(provider, secret, rawBody, sigHeader))
        return json({ error: 'invalid signature' }, 401)
    }
    let payload: Record<string, any>
    try {
      payload = JSON.parse(rawBody)
    }
    catch {
      return json({ error: 'invalid json' }, 400)
    }
    const parsed = parseTrackerWebhook(provider, payload)
    if (!parsed)
      return json({ ok: true, ignored: true })

    const links = await db.unsafe(
      'SELECT id, issue_id, project_id FROM issue_external_links WHERE provider = $1 AND (external_id = $2 OR external_key = $3)',
      [provider, parsed.externalId, parsed.externalKey ?? parsed.externalId],
    )
    let updated = 0
    for (const link of links ?? []) {
      await db.unsafe('UPDATE issue_external_links SET status = $1, synced_at = NOW() WHERE id = $2', [parsed.ticketStatus, link.id])
      if (parsed.nextIssueStatus) {
        await db.unsafe('UPDATE issues SET status = $1, snoozed_until = NULL WHERE id = $2', [parsed.nextIssueStatus, link.issue_id])
        await recordIssueActivity({
          issueId: String(link.issue_id),
          projectId: String(link.project_id),
          type: 'tracker_synced',
          data: { provider, external_id: parsed.externalId, status: parsed.nextIssueStatus },
        })
        updated++
      }
    }
    return json({ ok: true, updated })
  }

  return json({ error: 'not found' }, 404)
}

export function platformAction(op: PlatformOperation, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET') {
  return new Action({
    name: `Platform:${op}`,
    description: `BugHQ platform operation ${op}`,
    method,
    apiResponse: false,
    handle: (request: any) => handlePlatform(request, op),
  })
}
