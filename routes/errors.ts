import { route } from '@stacksjs/router'
import { errorAction } from '../app/Actions/Errors/ErrorAction'

/**
 * Error/session ingest, issue triage API, browser/desktop SDK scripts, and health probes.
 */
route.options('/errors', errorAction('cors', 'OPTIONS'))
route.options('/api/errors', errorAction('cors', 'OPTIONS'))
route.post('/errors', errorAction('ingest', 'POST')).skipCsrf()
route.post('/api/errors', errorAction('ingest', 'POST')).skipCsrf()

route.options('/errors/batch', errorAction('cors', 'OPTIONS'))
route.options('/api/errors/batch', errorAction('cors', 'OPTIONS'))
route.post('/errors/batch', errorAction('ingest.batch', 'POST')).skipCsrf()
route.post('/api/errors/batch', errorAction('ingest.batch', 'POST')).skipCsrf()

// Drop-in Sentry DSN / Envelope / Store compatibility (zero-migration SDK adoption)
route.options('/api/{projectId}/envelope', errorAction('cors', 'OPTIONS'))
route.options('/api/{projectId}/envelope/', errorAction('cors', 'OPTIONS'))
route.post('/api/{projectId}/envelope', errorAction('sentry.envelope', 'POST')).skipCsrf()
route.post('/api/{projectId}/envelope/', errorAction('sentry.envelope', 'POST')).skipCsrf()
route.options('/api/{projectId}/store', errorAction('cors', 'OPTIONS'))
route.options('/api/{projectId}/store/', errorAction('cors', 'OPTIONS'))
route.post('/api/{projectId}/store', errorAction('sentry.store', 'POST')).skipCsrf()
route.post('/api/{projectId}/store/', errorAction('sentry.store', 'POST')).skipCsrf()

route.options('/sessions', errorAction('cors', 'OPTIONS'))
route.post('/sessions', errorAction('sessions.ingest', 'POST')).skipCsrf()
route.post('/api/sessions', errorAction('sessions.ingest', 'POST')).skipCsrf()

route.get('/api/projects/{projectId}/issues', errorAction('issues.list', 'GET'))
route.get('/api/issues/{issueId}', errorAction('issues.show', 'GET'))
route.get('/api/issues/{issueId}/prompt', errorAction('issues.prompt', 'GET'))
route.post('/api/issues/{issueId}/resolve', errorAction('issues.resolve', 'POST')).skipCsrf()
route.post('/issue/{issueId}/status', errorAction('issues.status-form', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/issues/{issueId}/status', errorAction('issues.triage', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/issues/status', errorAction('issues.triage-bulk', 'POST')).skipCsrf()

route.get('/sdk.js', errorAction('sdk.script', 'GET'))
route.get('/api/sdk.js', errorAction('sdk.script', 'GET'))
route.get('/desktop-sdk.js', errorAction('sdk.desktop-script', 'GET'))
route.get('/api/desktop-sdk.js', errorAction('sdk.desktop-script', 'GET'))
route.post('/sdk/hello', errorAction('sdk.hello', 'POST')).skipCsrf()
route.post('/api/sdk/hello', errorAction('sdk.hello', 'POST')).skipCsrf()

route.health({ app: 'bughq', aliasPaths: ['/health'] })
