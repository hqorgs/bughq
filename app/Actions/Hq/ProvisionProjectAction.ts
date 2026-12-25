import { Action } from '@stacksjs/actions/runtime'
import { randomBytes } from 'node:crypto'
import { noStoreJson, requestInput } from '../../Hq/infra-releases'

export default new Action({
  name: 'ProvisionProjectAction',
  description: 'Answer an InfraHQ 1-click provisioning request with a project slug and keys',
  method: 'POST',
  apiResponse: false,

  async handle(request: any) {
    const body = requestInput(request)
    const slug = String(body.projectSlug || body.domain || 'default').trim().toLowerCase().replace(/[^a-z0-9.-]+/g, '-')
    return noStoreJson({
      ok: true,
      service: 'bughq',
      projectSlug: slug,
      key: `bhq_live_${randomBytes(16).toString('hex')}`,
      readKey: `bhq_read_${randomBytes(16).toString('hex')}`,
      deepLinkScheme: 'bughq://',
      provisionedAt: new Date().toISOString(),
    }, 201)
  },
})
