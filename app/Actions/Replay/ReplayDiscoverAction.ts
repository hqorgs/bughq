import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { currentUser, projectReadAccess, projectTriageAccess } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { authorizeIngest } from '../../Errors/ingest'
import { headerIngestKey } from '../../Errors/payload'
import { randomId } from '../../Errors/fingerprint'
import {
  getBugHqBlobStorage,
  recordEventAttachment,
  recordReplaySegment,
  recordUserFeedback,
} from '../../Replay/replay'
import {
  normalizeDiscoverDataset,
  resolveDiscoverGroupColumn,
  resolveDiscoverWindowSql,
  toSafeCsv,
} from '../../Discover/explorer'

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

export type ReplayDiscoverOperation =
  | 'replays.ingest'
  | 'replays.list'
  | 'replays.show'
  | 'feedback.ingest'
  | 'feedback.list'
  | 'attachments.upload'
  | 'attachments.list'
  | 'attachments.download'
  | 'discover.query'
  | 'dashboards.list'
  | 'dashboards.create'
  | 'dashboards.update'
  | 'dashboards.delete'

export async function handleReplayDiscover(request: any, op: ReplayDiscoverOperation): Promise<Response> {
  if (op === 'replays.ingest') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const res = await recordReplaySegment(auth.projectId, request.jsonBody ?? {})
    return json({ ok: true, ...res }, 201)
  }

  if (op === 'replays.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT * FROM session_replays WHERE project_id = $1 ORDER BY started_at DESC LIMIT 50',
      [projectId],
    )
    return json({ replays: rows ?? [] })
  }

  if (op === 'replays.show') {
    const projectId = String(request.params?.projectId ?? '')
    const replayId = String(request.params?.replayId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const [replay, segments] = await Promise.all([
      db.unsafe('SELECT * FROM session_replays WHERE id = $1 AND project_id = $2 LIMIT 1', [replayId, projectId]),
      db.unsafe('SELECT id, segment_index, payload_json, byte_size, created_at FROM replay_segments WHERE replay_id = $1 ORDER BY segment_index ASC LIMIT 100', [replayId]),
    ])
    if (!replay?.[0])
      return json({ error: 'replay not found' }, 404)
    return json({ replay: replay[0], segments: segments ?? [] })
  }

  if (op === 'feedback.ingest') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const msg = String(request.jsonBody?.message ?? request.jsonBody?.comments ?? '').trim()
    if (!msg)
      return json({ error: 'message is required' }, 400)
    const id = await recordUserFeedback(auth.projectId, request.jsonBody ?? {})
    return json({ ok: true, id }, 201)
  }

  if (op === 'feedback.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT * FROM user_feedback WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100',
      [projectId],
    )
    return json({ feedback: rows ?? [] })
  }

  if (op === 'attachments.upload') {
    const auth = await authorizeByIngestKey(request)
    if ('error' in auth)
      return auth.error
    const eventId = String(request.params?.eventId ?? '').trim()
    const body = request.jsonBody ?? {}
    const filename = String(body.filename ?? 'attachment.bin').trim()
    const rawContent = body.content_base64
      ? new Uint8Array(Buffer.from(String(body.content_base64), 'base64'))
      : new TextEncoder().encode(String(body.content ?? ''))
    if (!eventId || rawContent.byteLength === 0)
      return json({ error: 'eventId and attachment content are required' }, 400)
    const stored = await recordEventAttachment({
      projectId: auth.projectId,
      issueId: body.issue_id ?? null,
      eventId,
      filename,
      contentType: body.content_type,
      bytes: rawContent,
    })
    return json({ ok: true, ...stored }, 201)
  }

  if (op === 'attachments.list') {
    const eventId = String(request.params?.eventId ?? '')
    const ev = (await db.unsafe('SELECT project_id FROM error_events WHERE id = $1 LIMIT 1', [eventId]))?.[0]
    const access = await projectReadAccess(request, ev ? String(ev.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT id, filename, content_type, byte_size, sha256, created_at FROM event_attachments WHERE event_id = $1 ORDER BY created_at ASC',
      [eventId],
    )
    return json({ attachments: rows ?? [] })
  }

  if (op === 'attachments.download') {
    const attachmentId = String(request.params?.attachmentId ?? '')
    const row = (await db.unsafe('SELECT * FROM event_attachments WHERE id = $1 LIMIT 1', [attachmentId]))?.[0]
    const access = await projectReadAccess(request, row ? String(row.project_id) : '')
    if (!access.ok)
      return json({ error: access.error }, access.status)
    if (!row)
      return json({ error: 'not found' }, 404)
    const bytes = await getBugHqBlobStorage().readToUint8Array(String(row.storage_key))
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': String(row.content_type || 'application/octet-stream'),
        'Content-Disposition': `attachment; filename="${String(row.filename).replace(/"/g, '')}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  if (op === 'discover.query') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)

    const dataset = normalizeDiscoverDataset(request.query?.dataset)
    const windowSql = resolveDiscoverWindowSql(request.query?.window)
    const groupBy = resolveDiscoverGroupColumn(dataset, request.query?.groupBy ?? request.query?.group_by)
    const format = String(request.query?.format ?? 'json').toLowerCase()
    const limit = Math.min(200, Math.max(1, Number(request.query?.limit ?? 50) || 50))

    let rows: any[] = []
    if (dataset === 'errors') {
      rows = groupBy
        ? (await db.unsafe(
            `SELECT COALESCE(${groupBy}::text, 'unknown') AS group_value, COUNT(*)::int AS count
               FROM error_events
              WHERE project_id = $1 AND timestamp >= NOW() - INTERVAL '${windowSql}'
              GROUP BY group_value ORDER BY count DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
        : (await db.unsafe(
            `SELECT id, issue_id, error_type, severity, environment, release, message, timestamp
               FROM error_events
              WHERE project_id = $1 AND timestamp >= NOW() - INTERVAL '${windowSql}'
              ORDER BY timestamp DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
    }
    else if (dataset === 'transactions') {
      rows = groupBy
        ? (await db.unsafe(
            `SELECT COALESCE(${groupBy}::text, 'unknown') AS group_value,
                    COUNT(*)::int AS count,
                    ROUND(AVG(duration_ms)::numeric, 2) AS avg_ms,
                    ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_ms)::numeric, 2) AS p95_ms
               FROM perf_transactions
              WHERE project_id = $1 AND timestamp >= NOW() - INTERVAL '${windowSql}'
              GROUP BY group_value ORDER BY count DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
        : (await db.unsafe(
            `SELECT id, trace_id, name, op, status, duration_ms, environment, release, lcp_ms, timestamp
               FROM perf_transactions
              WHERE project_id = $1 AND timestamp >= NOW() - INTERVAL '${windowSql}'
              ORDER BY timestamp DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
    }
    else {
      rows = groupBy
        ? (await db.unsafe(
            `SELECT COALESCE(${groupBy}::text, 'unknown') AS group_value, COUNT(*)::int AS count
               FROM app_sessions
              WHERE project_id = $1 AND started_at >= NOW() - INTERVAL '${windowSql}'
              GROUP BY group_value ORDER BY count DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
        : (await db.unsafe(
            `SELECT id, release, environment, platform, status, errors, started_at
               FROM app_sessions
              WHERE project_id = $1 AND started_at >= NOW() - INTERVAL '${windowSql}'
              ORDER BY started_at DESC LIMIT $2`,
            [projectId, limit],
          )) ?? []
    }

    if (format === 'csv') {
      return new Response(toSafeCsv(rows), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="bughq-${dataset}.csv"`,
        },
      })
    }
    return json({ dataset, groupBy, count: rows.length, rows })
  }

  if (op === 'dashboards.list') {
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectReadAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const rows = await db.unsafe(
      'SELECT * FROM custom_dashboards WHERE project_id = $1 ORDER BY updated_at DESC LIMIT 50',
      [projectId],
    )
    return json({ dashboards: rows ?? [] })
  }

  if (op === 'dashboards.create') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const user = await currentUser(request)
    const title = String(request.jsonBody?.title ?? '').trim().slice(0, 160)
    if (!title)
      return json({ error: 'title is required' }, 400)
    const widgets = Array.isArray(request.jsonBody?.widgets) ? request.jsonBody.widgets.slice(0, 30) : []
    const id = randomId()
    await db.unsafe(
      `INSERT INTO custom_dashboards (id, project_id, user_id, title, description, widgets_json)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, projectId, user?.id ? Number(user.id) : null, title, request.jsonBody?.description ?? null, JSON.stringify(widgets)],
    )
    return json({ ok: true, id }, 201)
  }

  if (op === 'dashboards.update') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const dashboardId = String(request.params?.dashboardId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const body = request.jsonBody ?? {}
    await db.unsafe(
      `UPDATE custom_dashboards
          SET title = COALESCE($1, title),
              description = COALESCE($2, description),
              widgets_json = COALESCE($3::jsonb, widgets_json),
              updated_at = NOW()
        WHERE id = $4 AND project_id = $5`,
      [
        body.title ? String(body.title).trim().slice(0, 160) : null,
        body.description !== undefined ? String(body.description ?? '') : null,
        Array.isArray(body.widgets) ? JSON.stringify(body.widgets.slice(0, 30)) : null,
        dashboardId,
        projectId,
      ],
    )
    return json({ ok: true })
  }

  if (op === 'dashboards.delete') {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const projectId = String(request.params?.projectId ?? '')
    const dashboardId = String(request.params?.dashboardId ?? '')
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    await db.unsafe('DELETE FROM custom_dashboards WHERE id = $1 AND project_id = $2', [dashboardId, projectId])
    return json({ ok: true })
  }

  return json({ error: 'not found' }, 404)
}

export function replayDiscoverAction(op: ReplayDiscoverOperation, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET') {
  return new Action({
    name: `ReplayDiscover:${op}`,
    description: `BugHQ replay/discover operation ${op}`,
    method,
    apiResponse: false,
    handle: (request: any) => handleReplayDiscover(request, op),
  })
}
