import { route } from '@stacksjs/router'

/**
 * AI Autofix runs and GitHub repository connection.
 */
route.get('/api/issues/{issueId}/autofix', 'Actions/Autofix/ShowAutofixAction')
route.post('/api/issues/{issueId}/autofix', 'Actions/Autofix/TriggerAutofixAction').skipCsrf()
route.put('/api/projects/{projectId}/repository', 'Actions/Autofix/UpdateRepositoryAction').skipCsrf()
