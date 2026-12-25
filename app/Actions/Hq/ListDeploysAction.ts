import { Action } from '@stacksjs/actions/runtime'
import { response } from '@stacksjs/router'
import { hasBearerHeader, infraReleasesDb } from '../../Hq/infra-releases'

export default new Action({
  name: 'ListDeploysAction',
  description: 'List the 50 most recent InfraHQ release stamps',
  method: 'GET',
  apiResponse: false,

  async handle(request: any) {
    if (!hasBearerHeader(request))
      return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
    const rows = infraReleasesDb().query('SELECT * FROM infrahq_releases ORDER BY recorded_at DESC LIMIT 50').all()
    return response.json({ ok: true, data: rows })
  },
})
