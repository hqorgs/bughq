import { Action } from '@stacksjs/actions/runtime'
import { currentUser, ownsProject } from '../../Support/access'
import { PROJECT_SCOPES, projectTokens } from '../../Support/project-tokens'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'ListUploadTokensAction',
  description: 'List project-scoped symbol upload tokens',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    const projectId = String(request.params?.projectId ?? '')
    if (!(await ownsProject(user, projectId)))
      return json({ error: 'not found' }, 404)
    return json({ tokens: await projectTokens(projectId, PROJECT_SCOPES.upload) })
  },
})
