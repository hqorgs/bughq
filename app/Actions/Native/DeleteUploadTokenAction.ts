import { Action } from '@stacksjs/actions/runtime'
import { currentUser, ownsProject } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { PROJECT_SCOPES, revokeProjectToken } from '../../Support/project-tokens'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'DeleteUploadTokenAction',
  description: 'Revoke a project-scoped symbol upload token',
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
    await revokeProjectToken(projectId, PROJECT_SCOPES.upload, String(request.params?.tokenId ?? ''))
    return json({ ok: true })
  },
})
