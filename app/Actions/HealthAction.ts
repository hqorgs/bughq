import { Action } from '@stacksjs/actions/runtime'
import { healthResponse } from '../Support/health'

export default new Action({
  name: 'HealthAction',
  description: 'Readiness health check probing database and cache',
  method: 'GET',
  apiResponse: false,

  async handle() {
    return healthResponse()
  },
})
