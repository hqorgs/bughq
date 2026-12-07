import type { SessionUpdate } from './health'
import { createHash } from 'node:crypto'
import { db } from '@stacksjs/database'
import { ESCALATE_SQL } from './health'

export { parseSessions } from './health'

/**
 * Write session updates, one upsert per session.
 *
 * The status only escalates (see ESCALATE_SQL), `errors` accumulates, and the
 * earliest `started_at` wins, so a device replaying its offline queue in any
 * order converges on the same row. The user id is stored only as a hash: the
 * table needs to count distinct users, never to name one.
 */
const STATUS_RANK: Record<string, number> = { ok: 0, exited: 0, errored: 1, abnormal: 2, crashed: 3 }

function higherStatus(a: SessionUpdate['status'], b: SessionUpdate['status']): SessionUpdate['status'] {
  return (STATUS_RANK[b] ?? 0) > (STATUS_RANK[a] ?? 0) ? b : a
}

export async function recordSessions(projectId: string, sessions: SessionUpdate[]): Promise<void> {
  if (!sessions.length)
    return

  // Deduplicate by session id before a multi-row upsert so Postgres never hits
  // "ON CONFLICT DO UPDATE command cannot affect row a second time".
  const merged = new Map<string, SessionUpdate>()
  for (const s of sessions) {
    const prev = merged.get(s.id)
    if (!prev) {
      merged.set(s.id, { ...s })
    }
    else {
      prev.status = higherStatus(prev.status, s.status)
      prev.errors += s.errors
      if (!prev.release && s.release)
        prev.release = s.release
      if (!prev.platform && s.platform)
        prev.platform = s.platform
      if (!prev.userId && s.userId)
        prev.userId = s.userId
      if (s.startedAt < prev.startedAt)
        prev.startedAt = s.startedAt
    }
  }

  const rows = [...merged.values()]
  const params: unknown[] = []
  const placeholders: string[] = []
  for (const s of rows) {
    const userHash = s.userId ? createHash('sha256').update(`${projectId}:${s.userId}`).digest('hex') : null
    const base = params.length
    placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, NOW())`)
    params.push(projectId, s.id, s.release, s.environment, s.platform, s.status, s.errors, userHash, s.startedAt)
  }

  await db.unsafe(
    `INSERT INTO app_sessions (project_id, id, release, environment, platform, status, errors, user_hash, started_at, updated_at)
     VALUES ${placeholders.join(', ')}
     ON CONFLICT (project_id, id) DO UPDATE SET
       status      = ${ESCALATE_SQL},
       errors      = app_sessions.errors + EXCLUDED.errors,
       release     = CASE WHEN app_sessions.release = '' THEN EXCLUDED.release ELSE app_sessions.release END,
       platform    = COALESCE(app_sessions.platform, EXCLUDED.platform),
       user_hash   = COALESCE(app_sessions.user_hash, EXCLUDED.user_hash),
       started_at  = LEAST(app_sessions.started_at, EXCLUDED.started_at),
       updated_at  = NOW()`,
    params,
  )
}
