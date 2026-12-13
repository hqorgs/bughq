import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { projectReadAccess, projectTriageAccess } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { authorizeIngest } from '../../Errors/ingest'
import { headerIngestKey } from '../../Errors/payload'
import { randomId } from '../../Errors/fingerprint'
import {
  buildFlamegraphTree,
  computePerformanceSummary,
  detectNPlusOneSpans,
  normalizeTransaction,
  recordTransaction,
} from '../../Performance/tracing'
import {
  computeNextCronRun,
  evaluateCronMonitorState,
  recordCronCheckin,
  runUptimeProbe,
  type CronCheckinStatus,
} from '../../Monitors/monitors'
import { evaluateAndDispatchAlertRules, validateAlertActionUrl } from '../../Errors/alert-rules'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-BugHQ-Key, Authorization',
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } })
}

async function authorizeByIngestKey(request: any) {
  const body = request.jsonBody ?? {}
  const key = headerIngestKey(request.headers) ?? (body.key ? String(body.key) : null)
  const reqProj = request.params?.projectId ?? body.project ?? null
  const project = reqProj
    ? (await db.unsafe('SELECT id, ingest_key, is_active FROM projects WHERE id = $1 LIMIT 1', [String(reqProj)]))?.[0] ?? null
    : key
      ? (await db.unsafe('SELECT id, ingest_key, is_active FROM projects WHERE ingest_key = $1 LIMIT 1', [String(key)]))?.[0] ?? null
      : null
  const auth = authorizeIngest(project, key)
  if (!auth.ok || !project)
    return { error: json({ error: auth.ok ? 'unknown project' : auth.error }, auth.ok ? 404 : auth.status) }
  return { projectId: String(project.id) }
}

export type ObservabilityOperation =
  | 'traces.ingest'
  | 'traces.summary'
  | 'traces.show'
  | 'profiles.ingest'
  | 'profiles.list'
  | 'cron.list'
  | 'cron.create'
  | 'cron.delete'
  | 'cron.checkin'
  | 'uptime.list'
  | 'uptime.create'
  | 'uptime.delete'
  | 'uptime.run'

export async function handleObservability(request: any, op: ObservabilityOperation): Promise<Response> {
  if (op === 'traces.ingest') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const body = request.jsonBody ?? {}
    const list = Array.isArray(body.transactions) ? body.transactions : [body]
    const ids: string[] = []
    for (const raw of list.slice(0, 25)) {
      const tx = normalizeTransaction(raw)
      if (!tx)
        continue
      ids.push(await recordTransaction(auth.projectId, tx))
    }
    if (ids.length === 0)
      return json({ error: 'valid transaction payload required' }, 400)
    return json({ ok: true, accepted: ids.length, ids }, 201)
  }

  if (op === 'traces.summary') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = (await db.unsafe(
      'SELECT * FROM perf_transactions WHERE project_id = $1 ORDER BY timestamp DESC LIMIT 200',
      [projectId],
    )) ?? []
    const summary = computePerformanceSummary(rows)
    const recentSpans = (await db.unsafe(
      'SELECT op, description, duration_ms FROM perf_spans WHERE project_id = $1 AND op LIKE \'db%\' ORDER BY duration_ms DESC LIMIT 200',
      [projectId],
    )) ?? []
    const nPlusOne = detectNPlusOneSpans(recentSpans)
    return json({ summary, transactions: rows.slice(0, 50), n_plus_one: nPlusOne })
  }

  if (op === 'traces.show') {
    const projectId = String(request.params?.projectId ?? '')
    const traceId = String(request.params?.traceId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const [transactions, spans, profiles, correlatedErrors] = await Promise.all([
      db.unsafe('SELECT * FROM perf_transactions WHERE project_id = $1 AND trace_id = $2 ORDER BY timestamp ASC', [projectId, traceId]),
      db.unsafe('SELECT * FROM perf_spans WHERE project_id = $1 AND trace_id = $2 ORDER BY start_offset_ms ASC', [projectId, traceId]),
      db.unsafe('SELECT * FROM perf_profiles WHERE project_id = $1 AND trace_id = $2 ORDER BY created_at DESC LIMIT 5', [projectId, traceId]),
      db.unsafe(
        `SELECT id, issue_id, error_type, message, timestamp FROM error_events
          WHERE project_id = $1 AND metadata LIKE $2 ORDER BY timestamp DESC LIMIT 25`,
        [projectId, `%${traceId}%`],
      ),
    ])
    return json({
      trace_id: traceId,
      transactions: transactions ?? [],
      spans: spans ?? [],
      n_plus_one: detectNPlusOneSpans(spans ?? []),
      profiles: profiles ?? [],
      errors: correlatedErrors ?? [],
    })
  }

  if (op === 'profiles.ingest') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const body = request.jsonBody ?? {}
    const samples = Array.isArray(body.samples) ? body.samples as string[][] : []
    const flamegraph = body.flamegraph && typeof body.flamegraph === 'object'
      ? body.flamegraph
      : buildFlamegraphTree(samples)
    const id = randomId()
    await db.unsafe(
      `INSERT INTO perf_profiles (id, project_id, transaction_id, trace_id, platform, duration_ms, sample_count, flamegraph_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        auth.projectId,
        body.transaction_id ?? null,
        body.trace_id ?? null,
        body.platform ? String(body.platform).slice(0, 32) : null,
        Math.max(0, Number(body.duration_ms ?? 0) || 0),
        samples.length || Number(body.sample_count ?? 0) || 0,
        JSON.stringify(flamegraph),
      ],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'profiles.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe('SELECT * FROM perf_profiles WHERE project_id = $1 ORDER BY created_at DESC LIMIT 30', [projectId])
    return json({ profiles: rows ?? [] })
  }

  if (op === 'cron.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = (await db.unsafe('SELECT * FROM cron_monitors WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100', [projectId])) ?? []
    const monitors = rows.map((m: any) => ({
      ...m,
      computed_status: evaluateCronMonitorState({
        status: String(m.status),
        nextExpectedAt: m.next_expected_at ? String(m.next_expected_at) : null,
        lastCheckinAt: m.last_checkin_at ? String(m.last_checkin_at) : null,
        checkinMarginMin: Number(m.checkin_margin_min ?? 5),
        maxRuntimeMin: Number(m.max_runtime_min ?? 30),
      }),
    }))
    return json({ monitors })
  }

  if (op === 'cron.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    const slug = String(body.slug ?? body.name ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 128)
    const name = String(body.name ?? slug).trim().slice(0, 160)
    const schedule = String(body.schedule ?? '').trim()
    const timezone = String(body.timezone ?? 'UTC').trim().slice(0, 64) || 'UTC'
    const nextRun = computeNextCronRun(schedule, timezone)
    if (!slug || !nextRun)
      return json({ error: 'valid slug and 5-field cron schedule (or @hourly/@daily) are required' }, 400)
    const id = randomId()
    await db.unsafe(
      `INSERT INTO cron_monitors (id, project_id, slug, name, schedule, timezone, checkin_margin_min, max_runtime_min, next_expected_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        projectId,
        slug,
        name,
        schedule,
        timezone,
        Math.max(1, Math.min(1440, Math.floor(Number(body.checkin_margin_min ?? 5)) || 5)),
        Math.max(1, Math.min(1440, Math.floor(Number(body.max_runtime_min ?? 30)) || 30)),
        nextRun.toISOString(),
      ],
    )
    return json({ ok: true, id, slug, next_expected_at: nextRun.toISOString() }, 201)
  }

  if (op === 'cron.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const monitorId = String(request.params?.monitorId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM cron_monitors WHERE id = $1 AND project_id = $2', [monitorId, projectId])
    return json({ ok: true })
  }

  if (op === 'cron.checkin') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const slug = String(request.params?.slug ?? request.jsonBody?.monitor_slug ?? '').trim()
    if (!slug)
      return json({ error: 'monitor slug is required' }, 400)
    const rawStatus = String(request.jsonBody?.status ?? 'ok').toLowerCase()
    const status: CronCheckinStatus = rawStatus === 'in_progress' ? 'in_progress' : (rawStatus === 'error' ? 'error' : 'ok')
    const result = await recordCronCheckin(auth.projectId, slug, {
      status,
      durationMs: request.jsonBody?.duration_ms != null ? Number(request.jsonBody.duration_ms) : null,
      environment: request.jsonBody?.environment,
      schedule: request.jsonBody?.schedule,
      timezone: request.jsonBody?.timezone,
      payload: request.jsonBody && typeof request.jsonBody === 'object' ? request.jsonBody : null,
    })
    return json({ ok: true, ...result }, 201)
  }

  if (op === 'uptime.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe('SELECT * FROM uptime_monitors WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100', [projectId])
    return json({ monitors: rows ?? [] })
  }

  if (op === 'uptime.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    const name = String(body.name ?? '').trim().slice(0, 160)
    const url = String(body.url ?? '').trim()
    const check = validateAlertActionUrl(url)
    if (!name || !check.ok)
      return json({ error: check.error || 'name and valid https URL are required' }, 400)
    const id = randomId()
    await db.unsafe(
      `INSERT INTO uptime_monitors (id, project_id, name, url, method, expected_status, expected_body, interval_sec, timeout_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        projectId,
        name,
        url,
        String(body.method ?? 'GET').toUpperCase().slice(0, 16),
        Number(body.expected_status ?? 200) || 200,
        body.expected_body ? String(body.expected_body).slice(0, 255) : null,
        Math.max(30, Math.min(3600, Math.floor(Number(body.interval_sec ?? 60)) || 60)),
        Math.max(1000, Math.min(30_000, Math.floor(Number(body.timeout_ms ?? 10_000)) || 10_000)),
      ],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'uptime.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const monitorId = String(request.params?.monitorId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM uptime_monitors WHERE id = $1 AND project_id = $2', [monitorId, projectId])
    return json({ ok: true })
  }

  if (op === 'uptime.run') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const monitorId = String(request.params?.monitorId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const m = (await db.unsafe('SELECT * FROM uptime_monitors WHERE id = $1 AND project_id = $2 LIMIT 1', [monitorId, projectId]))?.[0]
    if (!m)
      return json({ error: 'monitor not found' }, 404)
    const probe = await runUptimeProbe({
      id: String(m.id),
      projectId,
      name: String(m.name),
      url: String(m.url),
      method: String(m.method ?? 'GET'),
      expectedStatus: Number(m.expected_status ?? 200),
      expectedBody: m.expected_body ?? null,
      timeoutMs: Number(m.timeout_ms ?? 10_000),
    })
    await db.unsafe(
      `INSERT INTO uptime_checks (id, monitor_id, project_id, ok, status_code, latency_ms, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomId(), monitorId, projectId, probe.ok, probe.statusCode, probe.latencyMs, probe.error],
    )
    await db.unsafe(
      `UPDATE uptime_monitors SET status = $1, last_status_code = $2, last_latency_ms = $3, last_checked_at = NOW() WHERE id = $4`,
      [probe.ok ? 'up' : 'down', probe.statusCode, probe.latencyMs, monitorId],
    )
    if (!probe.ok) {
      evaluateAndDispatchAlertRules(projectId, {
        trigger: 'uptime_down',
        title: `Uptime monitor "${m.name}" is down (${probe.error || 'failed'})`,
        level: 'fatal',
        environment: 'production',
      }).catch(() => {})
    }
    return json({ ok: true, result: probe })
  }

  return json({ error: 'not found' }, 404)
}

export function observabilityAction(op: ObservabilityOperation, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET') {
  return new Action({
    name: `Observability:${op}`,
    description: `BugHQ observability operation ${op}`,
    method,
    apiResponse: false,
    handle: (request: any) => handleObservability(request, op),
  })
}
