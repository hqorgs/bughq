import { route } from '@stacksjs/router'
import { projectAction } from '../app/Actions/Projects/ProjectAction'

/**
 * Project management, key rotation, read keys, team invites, and alert channels.
 */
route.get('/api/projects', projectAction('list', 'GET'))
route.post('/api/projects', projectAction('create', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/rotate-key', projectAction('rotate-key', 'POST')).skipCsrf()
route.post('/api/projects/{projectId}/read-key', projectAction('read-key.issue', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/read-key', projectAction('read-key.revoke', 'DELETE')).skipCsrf()
route.delete('/api/projects/{projectId}', projectAction('delete', 'DELETE')).skipCsrf()
route.post('/api/projects/{projectId}/archive', projectAction('archive', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/ingest-rules', projectAction('ingest-rules.get', 'GET'))
route.patch('/api/projects/{projectId}/ingest-rules', projectAction('ingest-rules.update', 'PATCH')).skipCsrf()

route.get('/api/projects/{projectId}/members', projectAction('members.list', 'GET')).skipCsrf()
route.post('/api/projects/{projectId}/members', projectAction('members.invite', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/members/{memberId}', projectAction('members.remove', 'DELETE')).skipCsrf()
route.post('/api/invites/accept', projectAction('invites.accept', 'POST')).skipCsrf()
route.get('/join/{token}', projectAction('invites.join', 'GET'))
route.get('/api/join/{token}', projectAction('invites.join', 'GET'))

route.get('/api/projects/{projectId}/channels', projectAction('channels.list', 'GET'))
route.post('/api/projects/{projectId}/channels', projectAction('channels.create', 'POST')).skipCsrf()
route.patch('/api/projects/{projectId}/channels/{channelId}', projectAction('channels.update', 'PATCH')).skipCsrf()
route.delete('/api/projects/{projectId}/channels/{channelId}', projectAction('channels.delete', 'DELETE')).skipCsrf()
route.post('/api/projects/{projectId}/channels/{channelId}/test', projectAction('channels.test', 'POST')).skipCsrf()
