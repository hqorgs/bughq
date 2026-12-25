import { Action } from '@stacksjs/actions/runtime'
import { response } from '@stacksjs/router'
import { infraReleasesDb } from '../../Hq/infra-releases'

export default new Action({
  name: 'SummaryAction',
  description: 'Describe bughq and its tracked deploys for InfraHQ federation',
  method: 'GET',
  apiResponse: false,

  async handle() {
    const releaseCount = (infraReleasesDb().query('SELECT COUNT(*) as c FROM infrahq_releases').get() as { c: number }).c
    return response.json({
      service: 'bughq',
      status: 'ok',
      trackedDeploys: releaseCount,
      capabilities: ['errors', 'releases', 'deploys', 'canary-rollback-hook', 'mcp'],
    })
  },
})
