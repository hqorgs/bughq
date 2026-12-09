import type { HqRequest } from '@stacksjs/hq/service'
import { Action } from '@stacksjs/actions/runtime'
import { hq } from '../../Hq/service'

export default new Action({
  name: 'UsageAction',
  description: 'Return plan meter usage for a read-key principal',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    return hq.usage(request as unknown as HqRequest)
  },
})
