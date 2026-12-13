import { route } from '@stacksjs/router'
import { replayDiscoverAction } from '../app/Actions/Replay/ReplayDiscoverAction'

/**
 * Session Replay, User Feedback Widget, Event Attachments (via @stacksjs/storage),
 * Discover Ad-Hoc Explorer (with CSV/JSON export), and Custom Dashboards.
 */
route.post('/api/replays', replayDiscoverAction('replays.ingest', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/replays', replayDiscoverAction('replays.list', 'GET'))
route.get('/api/projects/{projectId}/replays/{replayId}', replayDiscoverAction('replays.show', 'GET'))

route.post('/api/feedback', replayDiscoverAction('feedback.ingest', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/feedback', replayDiscoverAction('feedback.list', 'GET'))

route.post('/api/events/{eventId}/attachments', replayDiscoverAction('attachments.upload', 'POST')).skipCsrf()
route.get('/api/events/{eventId}/attachments', replayDiscoverAction('attachments.list', 'GET'))
route.get('/api/attachments/{attachmentId}', replayDiscoverAction('attachments.download', 'GET'))

route.get('/api/projects/{projectId}/discover', replayDiscoverAction('discover.query', 'GET'))
route.get('/api/projects/{projectId}/dashboards', replayDiscoverAction('dashboards.list', 'GET'))
route.post('/api/projects/{projectId}/dashboards', replayDiscoverAction('dashboards.create', 'POST')).skipCsrf()
route.patch('/api/projects/{projectId}/dashboards/{dashboardId}', replayDiscoverAction('dashboards.update', 'PATCH')).skipCsrf()
route.delete('/api/projects/{projectId}/dashboards/{dashboardId}', replayDiscoverAction('dashboards.delete', 'DELETE')).skipCsrf()
