import { Action } from '@stacksjs/actions/runtime'
import { db } from '@stacksjs/database'
import aiConfig from '../../../config/ai'
import { approvedTarget, autofixUnavailable } from '../../Autofix/policy'
import RunAutofix from '../../Jobs/RunAutofix'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { issueAccess, json, publicRun } from './shared'

export default new Action({
  name: 'TriggerAutofixAction',
  description: 'Queue a new AI Autofix run for an issue',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request)) return json({ error: 'origin mismatch' }, 403)
    const user = await currentUser(request)
    if (!user) return json({ error: 'unauthorized' }, 401)
    const access = await issueAccess(user, String(request.params?.issueId ?? ''))
    if (!access || !access.is_owner) return json({ error: 'not found' }, 404)
    const unavailable = autofixUnavailable(access.project_id)
    if (unavailable) return json({ error: unavailable }, 503)
    if (!access.repository) return json({ error: 'Connect a GitHub repository in project settings first.' }, 409)
    if (!approvedTarget(access.project_id, access.repository, access.repository_branch))
      return json({ error: 'Repository or base branch is not approved for this project.' }, 403)

    const active = (await db.unsafe(
      `SELECT id FROM autofix_runs WHERE issue_id = $1
       AND status IN ('queued', 'analyzing', 'planning', 'editing', 'creating_pr')
       ORDER BY created_at DESC LIMIT 1`,
      [access.id],
    ))?.[0]
    if (active) return json({ error: 'An Autofix run is already active.', run_id: active.id }, 409)

    const runId = globalThis.crypto.randomUUID()
    try {
      await db.unsafe(
        `INSERT INTO autofix_runs (id, issue_id, project_id, created_by, status, provider)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [runId, access.id, access.project_id, Number(user.id), 'queued', aiConfig.default],
      )
    }
    catch (error) {
      if ((error as { code?: string })?.code === '23505')
        return json({ error: 'An Autofix run is already active.' }, 409)
      throw error
    }
    try {
      await RunAutofix.dispatch({ runId })
    }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Could not dispatch Autofix.'
      await db.unsafe(
        'UPDATE autofix_runs SET status = $1, error = $2, completed_at = NOW(), updated_at = NOW() WHERE id = $3',
        ['failed', message.slice(0, 4000), runId],
      )
      return json({ error: 'Could not dispatch Autofix.' }, 503)
    }
    return json({ run: publicRun((await db.unsafe('SELECT * FROM autofix_runs WHERE id = $1 LIMIT 1', [runId]))?.[0]) }, 202)
  },
})
