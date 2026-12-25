import { Action } from '@stacksjs/actions/runtime'
import { noStoreJson, requestInput } from '../../Hq/infra-releases'

export default new Action({
  name: 'CreateSourcemapAction',
  description: 'Acknowledge an InfraHQ sourcemap upload for a release',
  method: 'POST',
  apiResponse: false,

  async handle(request: any) {
    const body = requestInput(request)
    return noStoreJson({ ok: true, release: String(body.release || 'latest'), uploadedFiles: Number(body.filesCount || 1) })
  },
})
