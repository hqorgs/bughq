import { describe, expect, it } from 'bun:test'
import { buildIssuePromptResponse } from '../../app/Errors/http'
import { highlightCode, highlightJson } from '../../app/Support/highlight'
import {
  buildCurlReplayCommand,
  buildIssuesDigestMarkdown,
  buildMarkdownBugReport,
  detectIssueVelocity,
  parseStackTrace,
} from '../../resources/functions/bughq-issues'
import { findChrome, stacks } from './besting'

describe('BugHQ Web & API Browser E2E (via besting)', () => {
  it('renders syntax-highlighted issue details, stack traces, JSON payloads, and interactive triage UI in real headless Chrome', async () => {
    const nowIso = new Date().toISOString()
    const recentIso = new Date(Date.now() - 10 * 60_000).toISOString()
    const sampleStack = [
      'RangeError: Resource serialization exceeded the maximum depth',
      '    at resolveValue (app/Actions/OrderIndex.ts:42:18)',
      '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    ].join('\n')

    const sampleIssue = {
      id: 'iss_web_1',
      project_id: 'bughq-web',
      title: 'RangeError: Resource serialization exceeded the maximum depth',
      culprit: 'resolveValue (app/Actions/OrderIndex.ts:42)',
      error_type: 'RangeError',
      level: 'fatal',
      status: 'unresolved',
      count: 64,
      first_seen: recentIso,
      last_seen: nowIso,
    }
    const sampleEvent = {
      id: 'ev_web_1',
      timestamp: nowIso,
      environment: 'production',
      release: '1.0.0',
      stack: sampleStack,
      message: 'Resource serialization exceeded the maximum depth',
      url: 'https://bughq.org/api/orders',
      metadata: {
        request: { method: 'POST', url: 'https://bughq.org/api/orders', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' }, data: { id: 1 } },
      },
    }

    let currentStatus = 'unresolved'

    await stacks.withServer({
      fetch: async (req) => {
        const url = new URL(req.url)
        if (url.pathname === '/health')
          return Response.json({ ok: true, app: 'bughq' })
        if (url.pathname === '/api/issues/iss_web_1/prompt') {
          const payload = buildIssuePromptResponse(sampleIssue, sampleEvent, {
            origin: url.origin,
            projectName: 'BugHQ Web',
          })
          if (url.searchParams.get('format') === 'markdown')
            return new Response(payload.prompt, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
          return Response.json(payload)
        }
        if (url.pathname === '/api/issues/iss_web_1/triage' && req.method === 'POST') {
          const body = await req.json() as { status?: string }
          if (body.status)
            currentStatus = body.status
          return Response.json({ ok: true, status: currentStatus })
        }
        if (url.pathname === '/issue/iss_web_1') {
          const highlightedStack = await highlightCode(sampleStack, 'stacktrace')
          const highlightedJson = await highlightJson(sampleEvent.metadata)
          const velocity = detectIssueVelocity({
            count: sampleIssue.count,
            firstSeen: sampleIssue.first_seen,
            lastSeen: sampleIssue.last_seen,
            status: currentStatus,
          })
          const curl = buildCurlReplayCommand({
            id: sampleEvent.id,
            timestamp: sampleEvent.timestamp,
            environment: sampleEvent.environment,
            release: sampleEvent.release,
            stackTrace: sampleEvent.stack,
            message: sampleEvent.message,
            url: sampleEvent.url,
            metadata: sampleEvent.metadata,
          })
          const frames = parseStackTrace(sampleStack, sampleIssue.error_type, sampleEvent.message)
          const report = buildMarkdownBugReport({
            issue: {
              id: sampleIssue.id,
              title: sampleIssue.title,
              culprit: sampleIssue.culprit,
              errorType: sampleIssue.error_type,
              level: sampleIssue.level,
              status: currentStatus,
              count: sampleIssue.count,
              firstSeen: sampleIssue.first_seen,
              lastSeen: sampleIssue.last_seen,
            },
            event: {
              id: sampleEvent.id,
              timestamp: sampleEvent.timestamp,
              environment: sampleEvent.environment,
              release: sampleEvent.release,
              stackTrace: sampleEvent.stack,
              message: sampleEvent.message,
            },
            projectName: 'BugHQ Web',
          })
          const digest = buildIssuesDigestMarkdown([{
            id: sampleIssue.id,
            title: sampleIssue.title,
            culprit: sampleIssue.culprit,
            errorType: sampleIssue.error_type,
            level: sampleIssue.level,
            status: currentStatus,
            count: sampleIssue.count,
            firstSeen: sampleIssue.first_seen,
            lastSeen: sampleIssue.last_seen,
          }], { projectName: 'BugHQ Web', baseUrl: url.origin })

          const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

          return new Response(
            `<!doctype html>
<html>
<head><meta charset="utf-8"><title>BugHQ Issue ${sampleIssue.id}</title></head>
<body>
  <h1 id="title">${escHtml(sampleIssue.title)}</h1>
  <div id="status">${escHtml(currentStatus)}</div>
  <div id="velocity">${escHtml(velocity?.label || '')}</div>
  <div id="frame-count">${frames[0]?.appCount ?? 0} app frames</div>
  <pre id="stack">${highlightedStack}</pre>
  <pre id="json">${highlightedJson}</pre>
  <code id="curl">${escHtml(curl)}</code>
  <textarea id="digest">${escHtml(digest)}</textarea>
  <textarea id="report">${escHtml(report)}</textarea>
  <button id="resolve-btn" type="button">Resolve Issue</button>
  <script>
    document.getElementById('resolve-btn').addEventListener('click', async () => {
      const r = await fetch('/api/issues/iss_web_1/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' })
      });
      const data = await r.json();
      document.getElementById('status').textContent = data.status;
    });
  </script>
</body>
</html>`,
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          )
        }
        return new Response('Not found', { status: 404 })
      },
    }, async (app) => {
      await app.assertOk('/health')

      // Verify /api/issues/{id}/prompt JSON + Markdown formats
      const promptJson = await app.json<{ issue_id: string, prompt: string, claude_command: string, top_frame: { line: string } }>('/api/issues/iss_web_1/prompt')
      expect(promptJson.status).toBe(200)
      expect(promptJson.body.issue_id).toBe('iss_web_1')
      expect(promptJson.body.top_frame.line).toBe('42')
      expect(promptJson.body.claude_command).toContain('claude ')

      const promptMd = await app.get('/api/issues/iss_web_1/prompt?format=markdown')
      expect(promptMd.status).toBe(200)
      expect(await promptMd.text()).toContain('RangeError')

      // Drive real headless Chrome CDP via besting
      expect(findChrome()).not.toBeNull()
      await app.browse(async (page, baseUrl) => {
        await page.visit(`${baseUrl}/issue/iss_web_1`)
        await page.assertSee('RangeError: Resource serialization exceeded the maximum depth')
        await page.assertSee('SPIKE')
        await page.assertSee('1 app frames')

        // Assert syntax highlighter emitted real tok-* spans for both stacktrace and JSON
        const tokenCounts = await page.evaluate(() => ({
          stackTokens: document.querySelectorAll('#stack span[class^="tok-"]').length,
          jsonTokens: document.querySelectorAll('#json span[class^="tok-"]').length,
          curlText: document.getElementById('curl')?.textContent || '',
        }))
        expect(tokenCounts.stackTokens).toBeGreaterThan(3)
        expect(tokenCounts.jsonTokens).toBeGreaterThan(3)
        expect(tokenCounts.curlText).toContain('<redacted>')
        expect(tokenCounts.curlText).not.toContain('Bearer secret')

        // Click Resolve Issue button in real browser and verify live status update
        await page.click('#resolve-btn')
        await page.waitForText('resolved')
        expect(currentStatus).toBe('resolved')
      }, { headless: true })
    })
  }, 30_000)
})
