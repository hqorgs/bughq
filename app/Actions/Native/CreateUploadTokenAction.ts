import { Action } from '@stacksjs/actions/runtime'
import { uploadTokenName } from '../../Errors/uploadTokens'
import { currentUser, ownsProject } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { mintProjectToken, PROJECT_SCOPES } from '../../Support/project-tokens'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export default new Action({
  name: 'CreateUploadTokenAction',
  description: 'Mint a project-scoped symbol upload token',
  method: 'POST',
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
    const name = uploadTokenName((request.jsonBody as { name?: unknown } | undefined)?.name)
    const created = await mintProjectToken(projectId, PROJECT_SCOPES.upload, name)
    return json({ token: created.token, id: created.id, name }, 201)
  },
})
