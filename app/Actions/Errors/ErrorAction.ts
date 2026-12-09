import { Action } from '@stacksjs/actions/runtime'
import type { ErrorOperation } from '../../Errors/http'
import { handleError } from '../../Errors/http'

export function errorAction(operation: ErrorOperation, method: 'GET' | 'POST' | 'OPTIONS') {
  return new Action({
    name: `Error ${operation}`,
    method,
    apiResponse: false,
    handle: request => handleError(request, operation),
  })
}
