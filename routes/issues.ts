import { route } from '@stacksjs/router'
import { issueWorkflowAction } from '../app/Actions/Issues/IssueWorkflowAction'

/**
 * Issue collaboration, ownership/CODEOWNERS, comments, activity log, tag
 * distributions, merging/unmerging, resolve-in-release, and saved searches.
 */
route.patch('/api/issues/{issueId}', issueWorkflowAction('issue.update', 'PATCH')).skipCsrf()
route.get('/api/issues/{issueId}/comments', issueWorkflowAction('comments.list', 'GET'))
route.post('/api/issues/{issueId}/comments', issueWorkflowAction('comments.create', 'POST')).skipCsrf()
route.delete('/api/issues/{issueId}/comments/{commentId}', issueWorkflowAction('comments.delete', 'DELETE')).skipCsrf()
route.get('/api/issues/{issueId}/activity', issueWorkflowAction('activity.list', 'GET'))
route.get('/api/issues/{issueId}/tags', issueWorkflowAction('tags.summary', 'GET'))
route.post('/api/issues/{issueId}/unmerge', issueWorkflowAction('issues.unmerge', 'POST')).skipCsrf()

route.post('/api/projects/{projectId}/issues/merge', issueWorkflowAction('issues.merge', 'POST')).skipCsrf()
route.get('/api/projects/{projectId}/ownership-rules', issueWorkflowAction('ownership.list', 'GET'))
route.post('/api/projects/{projectId}/ownership-rules', issueWorkflowAction('ownership.create', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/ownership-rules/{ruleId}', issueWorkflowAction('ownership.delete', 'DELETE')).skipCsrf()
route.post('/api/projects/{projectId}/ownership-rules/import-codeowners', issueWorkflowAction('ownership.import', 'POST')).skipCsrf()

route.get('/api/projects/{projectId}/saved-searches', issueWorkflowAction('saved-searches.list', 'GET'))
route.post('/api/projects/{projectId}/saved-searches', issueWorkflowAction('saved-searches.create', 'POST')).skipCsrf()
route.delete('/api/projects/{projectId}/saved-searches/{searchId}', issueWorkflowAction('saved-searches.delete', 'DELETE')).skipCsrf()
