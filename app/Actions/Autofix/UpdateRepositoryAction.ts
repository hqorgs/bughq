import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import { parseRepository, repositoryInfo, repositoryTree } from '../../Autofix/github'
import { approvedBase, approvedTarget, autofixUnavailable } from '../../Autofix/policy'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { json, ownerProject } from './shared'

export default new Action({
  name: 'UpdateRepositoryAction',
  description: 'Connect or disconnect a GitHub repository for project Autofix',
  method: 'PUT',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request)) return json({ error: 'origin mismatch' }, 403)
    const user = await currentUser(request)
    if (!user) return json({ error: 'unauthorized' }, 401)
    const project = await ownerProject(user, String(request.params?.projectId ?? ''))
    if (!project) return json({ error: 'not found' }, 404)

    const body = (request.jsonBody ?? {}) as Record<string, unknown>
    const repository = String(body.repository ?? '').trim()
    if (!repository) {
      await db.unsafe('UPDATE projects SET repository = NULL, repository_branch = NULL, updated_at = NOW() WHERE id = $1', [project.id])
      return json({ repository: null, repository_branch: null })
    }
    const unavailable = autofixUnavailable(project.id)
    if (unavailable) return json({ error: unavailable }, 503)
    try {
      const target = parseRepository(repository)
      const canonical = `${target.owner}/${target.repo}`
      const requested = String(body.branch || '').trim() || approvedBase(project.id, canonical) || ''
      if (!approvedTarget(project.id, canonical, requested))
        return json({ error: 'Repository or base branch is not approved for this project.' }, 403)
      const info = await repositoryInfo(target)
      const branch = requested || info.defaultBranch
      if (!branch || branch.length > 255) return json({ error: 'Enter a valid branch.' }, 400)
      await repositoryTree(target, branch)
      await db.unsafe(
        'UPDATE projects SET repository = $1, repository_branch = $2, updated_at = NOW() WHERE id = $3',
        [canonical, branch, project.id],
      )
      return json({ repository: canonical, repository_branch: branch })
    }
    catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Could not connect the repository.' }, 400)
    }
  },
})
