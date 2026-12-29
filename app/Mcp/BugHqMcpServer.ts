/**
 * BugHQ MCP Server built directly on `@stacksjs/ai`'s `createMCPServer`.
 *
 * Mounts at `/mcp` and `/api/mcp` so Claude Code, Codex, Cursor, and
 * Antigravity can query projects, search issues with Sentry-style queries,
 * inspect stack traces and release health, fetch AI fix prompts, comment,
 * assign, and triage production bugs directly over Model Context Protocol.
 */

import { createMCPServer, mcpTextResult } from '@stacksjs/ai'
import type { MCPServerInstance } from '@stacksjs/ai'
import { db } from '@stacksjs/database'
import { currentUser, projectReadAccess, projectTriageAccess } from '../Support/access'
import { buildIssuePromptResponse } from '../Errors/http'
import { randomId } from '../Errors/fingerprint'
import { computeTagDistributions, isIssuePriority, recordIssueActivity } from '../Errors/workflow'
import { isIssueStatus, SNOOZE_DURATIONS, snoozedUntil } from '../Errors/triage'
import { matchesIssueSearchQuery } from '../../resources/functions/bughq-search'
import { appUrl } from '../Support/urls'

export interface McpPrincipal {
  user: any | null
  request: Request
}

export interface BugHqMcpDeps {
  authenticate?: (request: Request) => Promise<McpPrincipal | Response>
  query?: (sql: string, params?: unknown[]) => Promise<any[]>
}

async function defaultAuthenticate(request: Request): Promise<McpPrincipal | Response> {
  const auth = String(request.headers.get('authorization') ?? '').trim()
  if (!/^bearer\s+\S+/i.test(auth))
    return Response.json({ error: 'Bearer token required for BugHQ MCP' }, { status: 401 })
  const user = await currentUser(request)
  if (user)
    return { user, request }
  // Also allow project-scoped read keys (validated per-project on tool call)
  return { user: null, request }
}

export function createBugHqMcpServer(deps: BugHqMcpDeps = {}): MCPServerInstance {
  const runSql = deps.query ?? ((sql: string, params: unknown[] = []) => db.unsafe(sql, params) as Promise<any[]>)
  const authenticate = deps.authenticate ?? defaultAuthenticate

  async function canReadProject(principal: McpPrincipal, projectId: string): Promise<boolean> {
    if (deps.authenticate)
      return true
    const access = await projectReadAccess(principal.request, projectId)
    return access.ok
  }

  async function canTriageProject(principal: McpPrincipal, projectId: string): Promise<boolean> {
    if (deps.authenticate)
      return true
    const access = await projectTriageAccess(principal.request, projectId)
    return access.ok
  }

  return createMCPServer<McpPrincipal>({
    name: 'bughq',
    version: '1.0.0',
    instructions: 'BugHQ production error tracking, release health, performance tracing, and AI triage server. Use search_issues to find bugs, get_issue_detail or get_issue_fix_prompt to inspect stack traces, and triage_issue or add_issue_comment to update status.',
    authenticate,
    tools: [
      {
        name: 'list_projects',
        title: 'List BugHQ Projects',
        description: 'List BugHQ projects accessible to the authenticated user.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, idempotentHint: true },
        async execute(_args, ctx) {
          if (!ctx.principal.user)
            return { isError: true, content: [{ type: 'text', text: 'Project-scoped read keys can query their project directly via search_issues(project_id).' }] }
          const email = String(ctx.principal.user.email ?? '').trim().toLowerCase()
          const rows = await runSql(
            `SELECT p.id, p.name, p.platform, p.repository, p.is_active, p.last_release, p.last_environment
               FROM projects p
              WHERE p.owner_id = $1
                 OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND lower(m.email) = $2)
              ORDER BY p.created_at DESC LIMIT 50`,
            [Number(ctx.principal.user.id), email],
          )
          return mcpTextResult({ projects: rows ?? [] })
        },
      },
      {
        name: 'search_issues',
        title: 'Search Project Issues',
        description: 'Search issues in a BugHQ project using Sentry-style structured queries (e.g. "is:unresolved level:fatal assigned:me !culprit:vendor").',
        inputSchema: {
          type: 'object',
          properties: {
            project_id: { type: 'string', description: 'BugHQ project ID / slug' },
            query: { type: 'string', description: 'Optional structured search query (is:unresolved level:fatal env:production ...)' },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          },
          required: ['project_id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, idempotentHint: true },
        async execute(args, ctx) {
          const projectId = String(args.project_id ?? '').trim()
          if (!(await canReadProject(ctx.principal, projectId)))
            return mcpTextResult(`Access denied to project ${projectId}.`, true)
          const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20) || 20))
          const rows = await runSql(
            `SELECT id, title, culprit, error_type, level, status, priority, assignee_email, resolved_in_release, count, first_seen, last_seen
               FROM issues WHERE project_id = $1 ORDER BY last_seen DESC LIMIT 100`,
            [projectId],
          )
          const rawQ = String(args.query ?? '').trim()
          const filtered = rawQ
            ? (rows ?? []).filter((r: any) => matchesIssueSearchQuery(r, rawQ, { currentUserEmail: ctx.principal.user?.email }))
            : (rows ?? [])
          return mcpTextResult({ total: filtered.length, issues: filtered.slice(0, limit) })
        },
      },
      {
        name: 'get_issue_detail',
        title: 'Get Issue Detail',
        description: 'Fetch full issue metadata, latest events, stack traces, tag distributions, and comments.',
        inputSchema: {
          type: 'object',
          properties: {
            issue_id: { type: 'string', description: 'BugHQ issue ID' },
          },
          required: ['issue_id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, idempotentHint: true },
        async execute(args, ctx) {
          const issueId = String(args.issue_id ?? '').trim()
          const issue = (await runSql('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
          if (!issue || !(await canReadProject(ctx.principal, String(issue.project_id))))
            return mcpTextResult(`Issue ${issueId} not found or access denied.`, true)
          const events = await runSql('SELECT * FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 10', [issueId])
          const comments = await runSql('SELECT id, author_email, body, created_at FROM issue_comments WHERE issue_id = $1 ORDER BY created_at ASC LIMIT 25', [issueId]).catch(() => [])
          return mcpTextResult({
            issue,
            events: events ?? [],
            tags: computeTagDistributions(events ?? []),
            comments: comments ?? [],
          })
        },
      },
      {
        name: 'get_issue_fix_prompt',
        title: 'Get AI Fix Prompt',
        description: 'Build an actionable AI debugging prompt with crashing stack frame, event context, and CLI commands for an issue.',
        inputSchema: {
          type: 'object',
          properties: {
            issue_id: { type: 'string', description: 'BugHQ issue ID' },
          },
          required: ['issue_id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, idempotentHint: true },
        async execute(args, ctx) {
          const issueId = String(args.issue_id ?? '').trim()
          const issue = (await runSql('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
          if (!issue || !(await canReadProject(ctx.principal, String(issue.project_id))))
            return mcpTextResult(`Issue ${issueId} not found or access denied.`, true)
          const latest = (await runSql('SELECT * FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 1', [issueId]))?.[0] ?? null
          const payload = buildIssuePromptResponse(issue, latest, { origin: appUrl() })
          return { content: [{ type: 'text', text: payload.prompt }], structuredContent: payload as unknown as Record<string, unknown> }
        },
      },
      {
        name: 'triage_issue',
        title: 'Triage Issue',
        description: `Update an issue status (resolved, unresolved, ignored), snooze duration (${SNOOZE_DURATIONS.join(', ')}, or clear), priority, assignee_email, or resolved_in_release.`,
        inputSchema: {
          type: 'object',
          properties: {
            issue_id: { type: 'string', description: 'BugHQ issue ID' },
            status: { type: 'string', enum: ['resolved', 'unresolved', 'ignored'] },
            snooze: { type: 'string', enum: [...SNOOZE_DURATIONS, 'clear'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
            assignee_email: { type: 'string' },
            resolved_in_release: { type: 'string' },
          },
          required: ['issue_id'],
          additionalProperties: false,
        },
        async execute(args, ctx) {
          const issueId = String(args.issue_id ?? '').trim()
          const issue = (await runSql('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
          if (!issue || !(await canTriageProject(ctx.principal, String(issue.project_id))))
            return mcpTextResult(`Issue ${issueId} not found or triage permission denied.`, true)

          const sets: string[] = []
          const params: unknown[] = []
          if (args.status !== undefined) {
            if (!isIssueStatus(args.status))
              return mcpTextResult('Invalid status.', true)
            params.push(args.status)
            sets.push(`status = $${params.length}`)
            sets.push('snoozed_until = NULL')
          }
          if (args.snooze !== undefined) {
            if (args.snooze === 'clear') {
              sets.push('snoozed_until = NULL')
            }
            else {
              const until = snoozedUntil(args.snooze)
              if (!until)
                return mcpTextResult('Invalid snooze duration.', true)
              params.push(until)
              sets.push(`snoozed_until = $${params.length}`)
              sets.push(`status = 'unresolved'`)
            }
          }
          if (args.priority !== undefined) {
            if (!isIssuePriority(args.priority))
              return mcpTextResult('Invalid priority.', true)
            params.push(args.priority)
            sets.push(`priority = $${params.length}`)
          }
          if (args.assignee_email !== undefined) {
            const clean = String(args.assignee_email).trim() || null
            params.push(clean)
            sets.push(`assignee_email = $${params.length}`)
          }
          if (args.resolved_in_release !== undefined) {
            const clean = String(args.resolved_in_release).trim() || null
            params.push(clean)
            sets.push(`resolved_in_release = $${params.length}`)
            if (clean)
              sets.push(`status = 'resolved'`)
          }
          if (sets.length === 0)
            return mcpTextResult('Provide at least one field to update.', true)

          params.push(issueId)
          await runSql(`UPDATE issues SET ${sets.join(', ')} WHERE id = $${params.length}`, params)
          await recordIssueActivity({
            issueId,
            projectId: String(issue.project_id),
            actorEmail: ctx.principal.user?.email ?? 'mcp',
            type: 'mcp_triaged',
            data: args,
          })
          return mcpTextResult({ ok: true, issue_id: issueId, updated: args })
        },
      },
      {
        name: 'add_issue_comment',
        title: 'Add Issue Comment',
        description: 'Post a Markdown root-cause analysis or note onto a BugHQ issue.',
        inputSchema: {
          type: 'object',
          properties: {
            issue_id: { type: 'string' },
            body: { type: 'string', minLength: 1, maxLength: 4000 },
          },
          required: ['issue_id', 'body'],
          additionalProperties: false,
        },
        async execute(args, ctx) {
          const issueId = String(args.issue_id ?? '').trim()
          const body = String(args.body ?? '').trim()
          const issue = (await runSql('SELECT id, project_id FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
          if (!issue || !(await canTriageProject(ctx.principal, String(issue.project_id))))
            return mcpTextResult(`Issue ${issueId} not found or triage permission denied.`, true)
          const id = randomId()
          const authorEmail = String(ctx.principal.user?.email ?? 'mcp-agent')
          await runSql(
            `INSERT INTO issue_comments (id, issue_id, project_id, author_id, author_email, body)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [id, issueId, String(issue.project_id), ctx.principal.user?.id ? Number(ctx.principal.user.id) : null, authorEmail, body],
          )
          return mcpTextResult({ ok: true, comment_id: id })
        },
      },
      {
        name: 'list_releases',
        title: 'List Release Health',
        description: 'List releases and crash-free session statistics for a BugHQ project.',
        inputSchema: {
          type: 'object',
          properties: {
            project_id: { type: 'string' },
          },
          required: ['project_id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, idempotentHint: true },
        async execute(args, ctx) {
          const projectId = String(args.project_id ?? '').trim()
          if (!(await canReadProject(ctx.principal, projectId)))
            return mcpTextResult(`Access denied to project ${projectId}.`, true)
          const rows = await runSql(
            `SELECT release, COUNT(*)::int AS sessions,
                    SUM(CASE WHEN status = 'crashed' THEN 1 ELSE 0 END)::int AS crashed,
                    SUM(CASE WHEN status = 'errored' THEN 1 ELSE 0 END)::int AS errored,
                    MAX(started_at) AS last_seen
               FROM app_sessions
              WHERE project_id = $1 AND release <> ''
              GROUP BY release
              ORDER BY last_seen DESC LIMIT 20`,
            [projectId],
          )
          return mcpTextResult({ releases: rows ?? [] })
        },
      },
    ],
    prompts: [
      {
        name: 'diagnose_issue',
        description: 'Generate a structured root-cause and fix prompt for a BugHQ issue ID.',
        arguments: [{ name: 'issue_id', description: 'BugHQ issue ID', required: true }],
        async get(args, ctx) {
          const issueId = String(args.issue_id ?? '').trim()
          const issue = (await runSql('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
          if (!issue || !(await canReadProject(ctx.principal, String(issue.project_id)))) {
            return {
              description: 'Issue unavailable',
              messages: [{ role: 'user', content: { type: 'text', text: `Issue ${issueId} was not found or access was denied.` } }],
            }
          }
          const latest = (await runSql('SELECT * FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 1', [issueId]))?.[0] ?? null
          const payload = buildIssuePromptResponse(issue, latest, { origin: appUrl() })
          return {
            description: `Fix BugHQ issue ${issueId}`,
            messages: [{ role: 'user', content: { type: 'text', text: payload.prompt } }],
          }
        },
      },
    ],
  })
}

let singleton: MCPServerInstance | null = null
export function bugHqMcpHandler(request: Request): Promise<Response> {
  if (!singleton)
    singleton = createBugHqMcpServer()
  return singleton.handle(request)
}
