import { describe, expect, it } from 'bun:test'
import { createBugHqMcpServer } from '../../app/Mcp/BugHqMcpServer'
import { SNOOZE_DURATIONS } from '../../app/Errors/triage'

function rpcRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://bughq.org/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer test-token',
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

describe('BugHQ MCP server (powered by @stacksjs/ai)', () => {
  it('offers exactly the snooze lengths the server accepts, and each one snoozes', async () => {
    // The tool used to offer 7d, which the server does not know, so a week's
    // snooze from an agent always came back as an invalid duration.
    const updates: unknown[][] = []
    const server = createBugHqMcpServer({
      authenticate: async req => ({ user: { id: 1, email: 'chris@bughq.org' }, request: req }),
      query: async (sql, params) => {
        if (sql.includes('FROM issues WHERE id'))
          return [{ id: 'iss_snooze', project_id: 'bughq', status: 'unresolved' }]
        if (sql.startsWith('UPDATE issues SET'))
          updates.push(params ?? [])
        return []
      },
    })
    const list = await (await server.handle(rpcRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }))).json() as any
    const triage = list.result.tools.find((t: any) => t.name === 'triage_issue')
    expect(triage.inputSchema.properties.snooze.enum).toEqual(['1h', '4h', '1d', '1w', 'clear'])
    expect(triage.inputSchema.properties.snooze.enum).toEqual([...SNOOZE_DURATIONS, 'clear'])

    for (const snooze of SNOOZE_DURATIONS) {
      const res = await (await server.handle(rpcRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'triage_issue', arguments: { issue_id: 'iss_snooze', snooze } },
      }))).json() as any
      expect({ snooze, error: res.result?.isError ?? res.error ?? false }).toEqual({ snooze, error: false })
    }
    expect(updates).toHaveLength(SNOOZE_DURATIONS.length)
    for (const params of updates)
      expect(String(params[0])).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('enforces Bearer authentication and serves initialize, tools/list, tools/call, and prompts/get', async () => {
    // Default authenticator rejects missing bearer
    const prodServer = createBugHqMcpServer()
    const unauth = await prodServer.handle(new Request('https://bughq.org/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } }),
    }))
    expect(unauth.status).toBe(401)

    const mockIssues = [
      {
        id: 'iss_mcp_1',
        project_id: 'bughq',
        title: 'RangeError: max depth exceeded',
        culprit: 'app/Actions/Order.ts:42',
        error_type: 'RangeError',
        level: 'fatal',
        status: 'unresolved',
        priority: 'high',
        assignee_email: 'chris@bughq.org',
        count: 19,
        first_seen: '2026-12-13T10:00:00.000Z',
        last_seen: '2026-12-13T12:00:00.000Z',
      },
    ]

    const server = createBugHqMcpServer({
      authenticate: async req => ({ user: { id: 1, email: 'chris@bughq.org' }, request: req }),
      query: async (sql) => {
        if (sql.includes('FROM issues WHERE project_id'))
          return mockIssues
        if (sql.includes('FROM issues WHERE id'))
          return mockIssues
        if (sql.includes('FROM error_events'))
          return [{ id: 'ev_1', stack: 'RangeError: max depth\n    at serialize (app/Actions/Order.ts:42:5)', environment: 'production', release: '1.0.0' }]
        return []
      },
    })

    const initRes = await server.handle(rpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', version: '1.0' } },
    }))
    expect(initRes.status).toBe(200)
    const initJson = await initRes.json() as any
    expect(initJson.result.serverInfo.name).toBe('bughq')

    const toolsRes = await server.handle(rpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }))
    const toolsJson = await toolsRes.json() as any
    const names = toolsJson.result.tools.map((t: any) => t.name)
    expect(names).toContain('search_issues')
    expect(names).toContain('get_issue_fix_prompt')
    expect(names).toContain('triage_issue')

    const searchRes = await server.handle(rpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'search_issues', arguments: { project_id: 'bughq', query: 'is:unresolved level:fatal assigned:me' } },
    }))
    const searchJson = await searchRes.json() as any
    const parsedSearch = JSON.parse(searchJson.result.content[0].text)
    expect(parsedSearch.total).toBe(1)
    expect(parsedSearch.issues[0].id).toBe('iss_mcp_1')

    const promptRes = await server.handle(rpcRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'get_issue_fix_prompt', arguments: { issue_id: 'iss_mcp_1' } },
    }))
    const promptJson = await promptRes.json() as any
    expect(promptJson.result.content[0].text).toContain('RangeError: max depth exceeded')
  })
})
