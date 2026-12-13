import { route } from '@stacksjs/router'
import { platformAction } from '../app/Actions/Platform/PlatformAction'

/**
 * Alert Rules Engine, Server-Side Releases/Commits/Deploys & Suspect Commits,
 * and Bidirectional Issue Tracker Sync (GitHub, Linear, Jira).
 */
route.get('/api/projects/{projectId}/alert-rules', platformAction('alert-rules.list', 'GET'))
route.post('/api/projects/{projectId}/alert-rules', platformAction('alert-rules.create', 'POST')).skipCsrf()
route.patch('/api/projects/{projectId}/alert-rules/{ruleId}', platformAction('alert-rules.update', 'PATCH')).skipCsrf()
route.delete('/api/projects/{projectId}/alert-rules/{ruleId}', platformAction('alert-rules.delete', 'DELETE')).skipCsrf()
route.get('/api/projects/{projectId}/alert-deliveries', platformAction('alert-deliveries.list', 'GET'))

route.get('/api/projects/{projectId}/releases/registry', platformAction('releases.registry', 'GET'))
route.post('/api/projects/{projectId}/releases', platformAction('releases.register', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/releases/{version}/commits', platformAction('releases.commits', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/releases/{version}/deploys', platformAction('releases.deploys', 'POST')).skipCsrf()
route.get('/api/issues/{issueId}/suspect-commits', platformAction('issues.suspect-commits', 'GET'))

route.get('/api/issues/{issueId}/links', platformAction('links.list', 'GET'))
route.post('/api/issues/{issueId}/links', platformAction('links.create', 'POST')).skipCsrf()
route.delete('/api/issues/{issueId}/links/{linkId}', platformAction('links.delete', 'DELETE')).skipCsrf()
route.post('/api/webhooks/trackers/{provider}', platformAction('webhooks.tracker', 'POST')).skipCsrf()
