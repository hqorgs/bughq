import { Action } from '@stacksjs/actions/runtime'
import aiConfig from '../../../config/ai'
import { approvedTarget, autofixUnavailable } from '../../Autofix/policy'
import { currentUser } from '../../Support/access'
import { issueAccess, json, latestRun, publicRun } from './shared'

export default new Action({
  name: 'ShowAutofixAction',
  description: 'Fetch latest AI Autofix run and repository config for an issue',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const user = await currentUser(request)
    if (!user) return json({ error: 'unauthorized' }, 401)
    const access = await issueAccess(user, String(request.params?.issueId ?? ''))
    if (!access) return json({ error: 'not found' }, 404)
    const enabled = !autofixUnavailable(access.project_id)
    return json({
      run: publicRun(await latestRun(access.id)),
      repository: access.repository || null,
      repository_branch: access.repository_branch || null,
      can_run: enabled && !!access.is_owner && !!access.repository && approvedTarget(access.project_id, access.repository, access.repository_branch),
      can_configure: enabled && !!access.is_owner,
      enabled,
      provider: aiConfig.default,
    })
  },
})
