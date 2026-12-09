import { Action } from '@stacksjs/actions/runtime'
import aiConfig from '../../../config/ai'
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
    return json({
      run: publicRun(await latestRun(access.id)),
      repository: access.repository || null,
      repository_branch: access.repository_branch || null,
      can_run: !!access.is_owner,
      enabled: aiConfig.autofix.enabled,
      provider: aiConfig.default,
    })
  },
})
