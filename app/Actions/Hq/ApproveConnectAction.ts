import { inviteBundle } from '../../Hq/bundle'
import { Action } from '@stacksjs/actions/runtime'
import { log } from '@stacksjs/logging'
import { rateLimit } from '../../Errors/limits'
import { ConnectRefusedError } from '../../Hq/adapter'
import { hq } from '../../Hq/service'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { json } from './shared'

const APPROVE_LIMIT = 10
const APPROVE_WINDOW_MS = 60_000

export default new Action({
  name: 'ApproveConnectAction',
  description: 'Approve a pending HQ connect request after verifying origin, session, rate limit, and confirmation code',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)

    const limit = await rateLimit(`hq-approve:${Number(user.id)}`, APPROVE_LIMIT, APPROVE_WINDOW_MS)
    if (!limit.ok)
      return json({ error: 'Too many attempts. Wait a minute and try again.' }, 429, { 'Retry-After': String(limit.retryAfter) })

    const code = String(request.params?.code ?? '')

    try {
      const result = await hq.approveConnect(code, { id: Number(user.id) }, (request.jsonBody as { confirm?: unknown } | undefined)?.confirm)
      if (!result.ok) {
        if (result.reason === 'confirmation_mismatch') {
          return json({
            error: 'That code does not match. Enter the confirmation code your terminal is showing.',
            reason: result.reason,
          }, 422)
        }
        if (result.reason === 'too_many_attempts') {
          return json({
            error: 'Too many failed confirmation attempts. Run the command again.',
            reason: result.reason,
          }, 429)
        }
        return json({
          error: result.reason === 'already_approved'
            ? 'This connection was already approved.'
            : 'This connection request has expired. Run the command again.',
          reason: result.reason,
        }, result.reason === 'already_approved' ? 409 : 410)
      }
      return json({ ok: true, project: result.project, bundleSent: await inviteBundle((request.jsonBody as { bundle?: unknown } | undefined)?.bundle, Number(user.id), String(result.project.id)) })
    }
    catch (error) {
      if (error instanceof ConnectRefusedError) {
        return json({
          error: error.message,
          reason: error.reason,
          ...(error.reason === 'project_limit' ? { upgrade: '/pricing' } : {}),
        }, error.reason === 'project_limit' ? 402 : 409)
      }
      log.error(`[hq] could not approve connect: ${error instanceof Error ? error.message : String(error)}`)
      return json({ error: 'Could not approve the connection. Please try again.' }, 500)
    }
  },
})
