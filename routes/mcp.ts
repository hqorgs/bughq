import { route } from '@stacksjs/router'
import { bugHqMcpHandler } from '../app/Mcp/BugHqMcpServer'

/**
 * BugHQ Model Context Protocol (MCP) Streamable HTTP endpoint powered by
 * `@stacksjs/ai`'s `createMCPServer`.
 */
route.post('/mcp', (req: Request) => bugHqMcpHandler(req)).skipCsrf()
route.get('/mcp', (req: Request) => bugHqMcpHandler(req))
route.delete('/mcp', (req: Request) => bugHqMcpHandler(req)).skipCsrf()

route.post('/api/mcp', (req: Request) => bugHqMcpHandler(req)).skipCsrf()
route.get('/api/mcp', (req: Request) => bugHqMcpHandler(req))
route.delete('/api/mcp', (req: Request) => bugHqMcpHandler(req)).skipCsrf()
