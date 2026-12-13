import { route } from '@stacksjs/router'
import { observabilityAction } from '../app/Actions/Observability/ObservabilityAction'

/**
 * Performance Monitoring (APM / Distributed Tracing), Continuous Profiling,
 * Cron Monitors, and Uptime Monitoring routes.
 */
route.post('/api/traces', observabilityAction('traces.ingest', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/performance', observabilityAction('traces.summary', 'GET'))
route.get('/api/projects/{projectId}/traces/{traceId}', observabilityAction('traces.show', 'GET'))

route.post('/api/profiles', observabilityAction('profiles.ingest', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/profiles', observabilityAction('profiles.list', 'GET'))

route.get('/api/projects/{projectId}/cron-monitors', observabilityAction('cron.list', 'GET'))
route.post('/api/projects/{projectId}/cron-monitors', observabilityAction('cron.create', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/cron-monitors/{monitorId}', observabilityAction('cron.delete', 'DELETE')).skipCsrf()
route.post('/api/monitors/{slug}/checkins', observabilityAction('cron.checkin', 'POST')).skipCsrf()

route.get('/api/projects/{projectId}/uptime-monitors', observabilityAction('uptime.list', 'GET'))
route.post('/api/projects/{projectId}/uptime-monitors', observabilityAction('uptime.create', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/uptime-monitors/{monitorId}', observabilityAction('uptime.delete', 'DELETE')).skipCsrf()
route.post('/api/projects/{projectId}/uptime-monitors/{monitorId}/run', observabilityAction('uptime.run', 'POST')).skipCsrf()
