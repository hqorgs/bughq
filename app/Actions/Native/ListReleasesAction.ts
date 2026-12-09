import type { ReleaseHealthRow } from '../../Releases/health'
import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { withCrashFree } from '../../Releases/health'
import { canAccessProject, currentUser } from '../../Support/access'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'ListReleasesAction',
  description: 'Return crash-free session metrics per release across all platforms',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    const projectId = String(request.params?.projectId ?? '')
    if (!(await canAccessProject(user, projectId)))
      return json({ error: 'not found' }, 404)
    const days = Math.max(1, Math.min(90, Number((request.query as Record<string, unknown> | undefined)?.days ?? 30) || 30))
    const rows = await db.unsafe(
      `SELECT release,
              COUNT(*)::int                                        AS sessions,
              COUNT(*) FILTER (WHERE status = 'crashed')::int      AS crashed,
              COUNT(*) FILTER (WHERE status = 'abnormal')::int     AS abnormal,
              COUNT(*) FILTER (WHERE status = 'errored')::int      AS errored,
              COUNT(DISTINCT user_hash)::int                       AS users,
              MIN(started_at)                                      AS first_seen,
              MAX(started_at)                                      AS last_seen
         FROM app_sessions
        WHERE project_id = $1 AND started_at > NOW() - make_interval(days => $2)
        GROUP BY release
        ORDER BY MAX(started_at) DESC
        LIMIT 20`,
      [projectId, days],
    )
    return json({ days, releases: withCrashFree((rows ?? []) as unknown as ReleaseHealthRow[]) })
  },
})
