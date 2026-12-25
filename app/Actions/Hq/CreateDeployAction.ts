import { Action } from '@stacksjs/actions/runtime'
import { response } from '@stacksjs/router'
import * as crypto from 'node:crypto'
import { hasBearerHeader, infraReleasesDb, requestInput } from '../../Hq/infra-releases'

export default new Action({
  name: 'CreateDeployAction',
  description: 'Record an InfraHQ release stamp for crash attribution and canary rollback',
  method: 'POST',
  apiResponse: false,

  async handle(request: any) {
    if (!hasBearerHeader(request))
      return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
    const body = requestInput(request)
    const id = `rel-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
    const recordedAt = new Date().toISOString()
    const deploy = {
      id,
      deploymentId: String(body.deploymentId || `dep-${Date.now().toString(36)}`),
      release: String(body.release || body.commitSha || 'HEAD'),
      environment: String(body.environment || 'production'),
      provider: String(body.provider || 'hetzner'),
      previewUrl: body.previewUrl ? String(body.previewUrl) : undefined,
      recordedAt,
    }
    infraReleasesDb().prepare('INSERT INTO infrahq_releases (id, deployment_id, release_sha, environment, provider, preview_url, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(deploy.id, deploy.deploymentId, deploy.release, deploy.environment, deploy.provider, deploy.previewUrl || null, deploy.recordedAt)
    return response.json({ ok: true, recordedAt, deploy }, 201)
  },
})
