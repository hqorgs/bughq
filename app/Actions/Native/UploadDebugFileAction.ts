import { Action } from '@stacksjs/actions/runtime'
import { handleDebugFileUpload } from '../../Symbols/upload'

export default new Action({
  name: 'UploadDebugFileAction',
  description: 'Upload a dSYM, ProGuard mapping, or JS sourcemap using a project upload token',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    return handleDebugFileUpload(request)
  },
})
