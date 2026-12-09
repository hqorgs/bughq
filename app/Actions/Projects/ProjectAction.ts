import { Action } from '@stacksjs/actions/runtime'
import type { ProjectOperation } from '../../Projects/http'
import { handleProject } from '../../Projects/http'

export function projectAction(operation: ProjectOperation, method: 'GET' | 'POST' | 'PATCH' | 'DELETE') {
  return new Action({
    name: `Project ${operation}`,
    method,
    apiResponse: false,
    handle: request => handleProject(request, operation),
  })
}
