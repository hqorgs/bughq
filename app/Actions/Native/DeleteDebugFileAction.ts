import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { currentUser, ownsProject } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'DeleteDebugFileAction',
  description: 'Delete an uploaded debug file from a project',
  method: 'DELETE',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    const projectId = String(request.params?.projectId ?? '')
    if (!(await ownsProject(user, projectId)))
      return json({ error: 'not found' }, 404)
    await db.unsafe('DELETE FROM debug_files WHERE id = $1 AND project_id = $2', [request.params?.fileId, projectId])
    return json({ ok: true })
  },
})
