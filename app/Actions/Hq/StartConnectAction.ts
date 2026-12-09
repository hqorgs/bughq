import type { HqRequest } from '@stacksjs/hq/service'
import { Action } from '@stacksjs/actions/runtime'
import { rateLimit } from '../../Errors/limits'
import { hq } from '../../Hq/service'
import { clientIp } from '../../Support/client-ip'
import { json } from './shared'

const START_LIMIT = 10
const START_WINDOW_MS = 60_000

export default new Action({
  name: 'StartConnectAction',
  description: 'Issue a CLI connect code and confirmation code',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    const limit = await rateLimit(`hq-connect:${clientIp(request)}`, START_LIMIT, START_WINDOW_MS)
    if (!limit.ok)
      return json({ error: 'rate limited' }, 429, { 'Retry-After': String(limit.retryAfter) })
    return hq.startConnect(request as unknown as HqRequest)
  },
})
