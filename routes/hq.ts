import { route } from '@stacksjs/router'

/**
 * HQ connect and usage endpoints (`@stacksjs/hq/service`), mounted at root.
 */
route.post('/api/cli/connect', 'Actions/Hq/StartConnectAction').skipCsrf()
route.get('/api/cli/connect/{code}', 'Actions/Hq/PollConnectAction')
route.get('/api/v1/usage', 'Actions/Hq/UsageAction')
route.post('/api/cli/connect/{code}/approve', 'Actions/Hq/ApproveConnectAction').skipCsrf()
