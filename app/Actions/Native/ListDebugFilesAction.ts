import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { canAccessProject, currentUser } from '../../Support/access'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'ListDebugFilesAction',
  description: 'List uploaded debug files for a project',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    const projectId = String(request.params?.projectId ?? '')
    if (!(await canAccessProject(user, projectId)))
      return json({ error: 'not found' }, 404)
    const files = await db.unsafe(
      `SELECT id, kind, debug_id, code_name, arch, release, symbol_count, size_bytes, created_at
         FROM debug_files WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [projectId],
    )
    return json({ files: files ?? [] })
  },
})
