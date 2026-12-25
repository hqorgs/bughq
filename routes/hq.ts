import { route } from '@stacksjs/router'

/**
 * HQ connect, usage, and InfraHQ deployment federation endpoints (`@stacksjs/hq/service`), mounted at root.
 */
route.post('/api/cli/connect', 'Actions/Hq/StartConnectAction').skipCsrf().rateLimit(10, 'minute')
route.get('/api/cli/connect/{code}', 'Actions/Hq/PollConnectAction').rateLimit(120, 'minute')
route.get('/api/v1/usage', 'Actions/Hq/UsageAction')
route.post('/api/cli/connect/{code}/approve', 'Actions/Hq/ApproveConnectAction').skipCsrf()

// InfraHQ -> BugHQ persistent release/deploy stamp receiver for commit-level crash attribution & canary rollback
route.post('/api/v1/deploys', 'Actions/Hq/CreateDeployAction').skipCsrf().rateLimit(120, 'minute')
route.get('/api/v1/deploys', 'Actions/Hq/ListDeploysAction').rateLimit(60, 'minute')
route.get('/api/v1/summary', 'Actions/Hq/SummaryAction')

// Evaluates crash-rate spike against a recorded InfraHQ deployment and emits a signed regression payload
route.post('/api/v1/releases/{sha}/check-regression', 'Actions/Hq/CheckRegressionAction').skipCsrf().rateLimit(60, 'minute')
