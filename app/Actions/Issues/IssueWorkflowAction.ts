import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { currentUser, projectReadAccess, projectTriageAccess } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { randomId } from '../../Errors/fingerprint'
import {
  computeTagDistributions,
  type IssuePriority,
  type OwnershipMatcherType,
  parseCodeowners,
  recordIssueActivity,
} from '../../Errors/workflow'
import { checkInput } from '../../Support/action-input'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function issueForUser(request: any, issueId: string, requireWrite = false) {
  const issue = (await db.unsafe('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
  const projectId = issue ? String(issue.project_id) : ''
  const access = requireWrite
    ? await projectTriageAccess(request, projectId)
    : await projectReadAccess(request, projectId)
  if (!access.ok)
    return { error: json({ error: access.error }, access.status) }
  if (!issue)
    return { error: json({ error: 'not found' }, 404) }
  const user = await currentUser(request)
  return { issue, user }
}


export type IssueWorkflowOperation =
  | 'issue.update'
  | 'comments.list'
  | 'comments.create'
  | 'comments.delete'
  | 'activity.list'
  | 'tags.summary'
  | 'issues.merge'
  | 'issues.unmerge'
  | 'ownership.list'
  | 'ownership.create'
  | 'ownership.delete'
  | 'ownership.import'
  | 'saved-searches.list'
  | 'saved-searches.create'
  | 'saved-searches.delete'

export async function handleIssueWorkflow(request: any, op: IssueWorkflowOperation): Promise<Response> {
  if (op === 'issue.update') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, true)
    if ('error' in resolved)
      return resolved.error
    const { issue, user } = resolved
    const body = request.jsonBody && typeof request.jsonBody === 'object' ? request.jsonBody : {}
    const sets: string[] = []
    const params: unknown[] = []
    const changes: Record<string, unknown> = {}

    if ('assignee_email' in body || 'assignee' in body) {
      const raw = body.assignee_email ?? body.assignee
      const email = raw === null || String(raw).trim() === '' ? null : String(raw).trim().slice(0, 255)
      params.push(email)
      sets.push(`assignee_email = $${params.length}`)
      changes.assignee_email = email
    }
    if ('priority' in body) {
      const checked = await checkInput<{ priority: IssuePriority }>({ priority: body.priority }, { priority: 'IssuePriority' })
      if (!checked.ok)
        return json({ error: checked.message }, 400)
      params.push(checked.value.priority)
      sets.push(`priority = $${params.length}`)
      changes.priority = checked.value.priority
    }
    if ('resolved_in_release' in body) {
      const rel = body.resolved_in_release === null || String(body.resolved_in_release).trim() === ''
        ? null
        : String(body.resolved_in_release).trim().slice(0, 128)
      params.push(rel)
      sets.push(`resolved_in_release = $${params.length}`)
      if (rel) {
        sets.push(`status = 'resolved'`)
        sets.push(`snoozed_until = NULL`)
      }
      changes.resolved_in_release = rel
    }
    if (sets.length === 0)
      return json({ error: 'no valid fields to update' }, 400)

    params.push(issueId)
    await db.unsafe(`UPDATE issues SET ${sets.join(', ')} WHERE id = $${params.length}`, params)
    await recordIssueActivity({
      issueId,
      projectId: String(issue.project_id),
      actorId: user?.id ? Number(user.id) : null,
      actorEmail: user?.email ?? null,
      type: 'resolved_in_release' in changes ? 'resolved_in_release' : ('assignee_email' in changes ? 'assigned' : 'updated'),
      data: changes,
    })
    const updated = (await db.unsafe('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
    return json({ ok: true, issue: updated })
  }

  if (op === 'comments.list') {
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, false)
    if ('error' in resolved)
      return resolved.error
    const rows = await db.unsafe(
      'SELECT id, issue_id, author_email, body, created_at, updated_at FROM issue_comments WHERE issue_id = $1 ORDER BY created_at ASC LIMIT 100',
      [issueId],
    )
    return json({ comments: rows ?? [] })
  }

  if (op === 'comments.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, true)
    if ('error' in resolved)
      return resolved.error
    const { issue, user } = resolved
    const text = String(request.jsonBody?.body ?? '').trim().slice(0, 4000)
    if (!text)
      return json({ error: 'comment body is required' }, 400)
    const id = randomId()
    const authorEmail = String(user?.email ?? 'api-token')
    await db.unsafe(
      `INSERT INTO issue_comments (id, issue_id, project_id, author_id, author_email, body)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, issueId, String(issue.project_id), user?.id ? Number(user.id) : null, authorEmail, text],
    )
    await recordIssueActivity({
      issueId,
      projectId: String(issue.project_id),
      actorId: user?.id ? Number(user.id) : null,
      actorEmail: authorEmail,
      type: 'commented',
      data: { comment_id: id, preview: text.slice(0, 120) },
    })
    const created = (await db.unsafe('SELECT * FROM issue_comments WHERE id = $1 LIMIT 1', [id]))?.[0]
    return json({ ok: true, comment: created }, 201)
  }

  if (op === 'comments.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const commentId = String(request.params?.commentId ?? '')
    const resolved = await issueForUser(request, issueId, true)
    if ('error' in resolved)
      return resolved.error
    await db.unsafe('DELETE FROM issue_comments WHERE id = $1 AND issue_id = $2', [commentId, issueId])
    return json({ ok: true })
  }

  if (op === 'activity.list') {
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, false)
    if ('error' in resolved)
      return resolved.error
    const rows = await db.unsafe(
      'SELECT id, issue_id, actor_email, type, data, created_at FROM issue_activities WHERE issue_id = $1 ORDER BY created_at DESC LIMIT 100',
      [issueId],
    )
    return json({ activities: rows ?? [] })
  }

  if (op === 'tags.summary') {
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, false)
    if ('error' in resolved)
      return resolved.error
    const events = await db.unsafe(
      'SELECT environment, release, browser, os, framework, metadata FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 200',
      [issueId],
    )
    return json({ tags: computeTagDistributions(events ?? []) })
  }

  if (op === 'issues.merge') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const primaryId = String(request.jsonBody?.primary_id ?? request.jsonBody?.primaryId ?? '').trim()
    const rawSources = request.jsonBody?.source_ids ?? request.jsonBody?.sourceIds
    const sourceIds = Array.isArray(rawSources)
      ? [...new Set(rawSources.map((s: unknown) => String(s ?? '').trim()).filter(id => id && id !== primaryId))].slice(0, 25)
      : []
    if (!primaryId || sourceIds.length === 0)
      return json({ error: 'primary_id and non-empty source_ids are required' }, 400)

    const primary = (await db.unsafe('SELECT * FROM issues WHERE id = $1 AND project_id = $2 LIMIT 1', [primaryId, projectId]))?.[0]
    if (!primary)
      return json({ error: 'primary issue not found' }, 404)

    const user = await currentUser(request)
    let movedCount = 0
    for (const srcId of sourceIds) {
      const src = (await db.unsafe('SELECT id, count, first_seen, last_seen FROM issues WHERE id = $1 AND project_id = $2 LIMIT 1', [srcId, projectId]))?.[0]
      if (!src)
        continue
      await db.unsafe('UPDATE error_events SET issue_id = $1 WHERE issue_id = $2 AND project_id = $3', [primaryId, srcId, projectId])
      await db.unsafe(
        `UPDATE issues
         SET count = COALESCE(count, 0) + $1,
             first_seen = LEAST(COALESCE(first_seen, $2), COALESCE($2, first_seen)),
             last_seen = GREATEST(COALESCE(last_seen, $3), COALESCE($3, last_seen))
         WHERE id = $4`,
        [Number(src.count ?? 0), src.first_seen, src.last_seen, primaryId],
      )
      await db.unsafe(
        `UPDATE issues SET status = 'ignored', merged_into_issue_id = $1 WHERE id = $2 AND project_id = $3`,
        [primaryId, srcId, projectId],
      )
      movedCount++
    }
    await recordIssueActivity({
      issueId: primaryId,
      projectId,
      actorId: user?.id ? Number(user.id) : null,
      actorEmail: user?.email ?? null,
      type: 'merged',
      data: { source_ids: sourceIds, merged_count: movedCount },
    })
    return json({ ok: true, primary_id: primaryId, merged: movedCount })
  }

  if (op === 'issues.unmerge') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const issueId = String(request.params?.issueId ?? '')
    const resolved = await issueForUser(request, issueId, true)
    if ('error' in resolved)
      return resolved.error
    const { issue, user } = resolved
    await db.unsafe(
      `UPDATE issues SET merged_into_issue_id = NULL, status = 'unresolved' WHERE id = $1`,
      [issueId],
    )
    await recordIssueActivity({
      issueId,
      projectId: String(issue.project_id),
      actorId: user?.id ? Number(user.id) : null,
      actorEmail: user?.email ?? null,
      type: 'unmerged',
      data: { previous_primary: issue.merged_into_issue_id ?? null },
    })
    return json({ ok: true, id: issueId })
  }

  if (op === 'ownership.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT id, matcher_type, pattern, owner_email, priority, created_at FROM project_ownership_rules WHERE project_id = $1 ORDER BY priority DESC, created_at ASC',
      [projectId],
    )
    return json({ rules: rows ?? [] })
  }

  if (op === 'ownership.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    const matcher = await checkInput<{ matcher_type: OwnershipMatcherType }>(
      { matcher_type: body.matcher_type ?? body.matcherType ?? 'path' },
      { matcher_type: 'OwnershipMatcher' },
    )
    if (!matcher.ok)
      return json({ error: matcher.message }, 400)
    const matcherType = matcher.value.matcher_type
    const pattern = String(body.pattern ?? '').trim().slice(0, 255)
    const ownerEmail = String(body.owner_email ?? body.ownerEmail ?? '').trim().slice(0, 255)
    if (!pattern || !ownerEmail)
      return json({ error: 'pattern and owner_email are required' }, 400)
    const priority = Math.max(-1000, Math.min(1000, Math.floor(Number(body.priority ?? 0)) || 0))
    const id = randomId()
    await db.unsafe(
      `INSERT INTO project_ownership_rules (id, project_id, matcher_type, pattern, owner_email, priority)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, projectId, matcherType, pattern, ownerEmail, priority],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'ownership.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const ruleId = String(request.params?.ruleId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM project_ownership_rules WHERE id = $1 AND project_id = $2', [ruleId, projectId])
    return json({ ok: true })
  }

  if (op === 'ownership.import') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const content = String(request.jsonBody?.codeowners ?? '').trim()
    const parsed = parseCodeowners(content)
    if (parsed.length === 0)
      return json({ error: 'no valid CODEOWNERS rules found' }, 400)
    for (const rule of parsed.slice(0, 100)) {
      await db.unsafe(
        `INSERT INTO project_ownership_rules (id, project_id, matcher_type, pattern, owner_email, priority)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [randomId(), projectId, rule.matcherType, rule.pattern, rule.ownerEmail, rule.priority ?? 0],
      )
    }
    return json({ ok: true, imported: Math.min(parsed.length, 100) }, 201)
  }

  if (op === 'saved-searches.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT id, name, query, is_pinned, created_at FROM issue_saved_searches WHERE project_id = $1 ORDER BY is_pinned DESC, created_at DESC LIMIT 50',
      [projectId],
    )
    return json({ searches: rows ?? [] })
  }

  if (op === 'saved-searches.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const user = await currentUser(request)
    const name = String(request.jsonBody?.name ?? '').trim().slice(0, 128)
    const query = String(request.jsonBody?.query ?? '').trim().slice(0, 1000)
    if (!name || !query)
      return json({ error: 'name and query are required' }, 400)
    const id = randomId()
    await db.unsafe(
      `INSERT INTO issue_saved_searches (id, project_id, user_id, name, query, is_pinned)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, projectId, user?.id ? Number(user.id) : null, name, query, Boolean(request.jsonBody?.is_pinned)],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'saved-searches.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const searchId = String(request.params?.searchId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM issue_saved_searches WHERE id = $1 AND project_id = $2', [searchId, projectId])
    return json({ ok: true })
  }

  return json({ error: 'not found' }, 404)
}

export function issueWorkflowAction(op: IssueWorkflowOperation, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET') {
  return new Action({
    name: `IssueWorkflow:${op}`,
    description: `BugHQ issue workflow operation ${op}`,
    method,
    apiResponse: false,
    handle: (request: any) => handleIssueWorkflow(request, op),
  })
}
