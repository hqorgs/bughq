import type { HqRequest } from '@stacksjs/hq/service'
import { Action } from '@stacksjs/actions/runtime'
import { rateLimit } from '../../Errors/limits'
import { hq } from '../../Hq/service'
import { clientIp } from '../../Support/client-ip'
import { json } from './shared'

const POLL_LIMIT = 120
const POLL_WINDOW_MS = 60_000

export default new Action({
  name: 'PollConnectAction',
  description: 'Poll an HQ CLI connect code for pending or approved grant',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const limit = await rateLimit(`hq-poll:${clientIp(request)}`, POLL_LIMIT, POLL_WINDOW_MS)
    if (!limit.ok)
      return json({ error: 'rate limited' }, 429, { 'Retry-After': String(limit.retryAfter) })
    return hq.pollConnect(request as unknown as HqRequest)
  },
})
