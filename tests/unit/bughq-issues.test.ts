import type { STXNode } from '@stacksjs/stx/native'
import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileScreenFile } from '@stacksjs/stx/native'
import {
  buildAiCliCommand,
  buildAiFixPrompt,
  buildCurlReplayCommand,
  buildEditorFileUrl,
  buildIssuesDigestMarkdown,
  buildMarkdownBugReport,
  collapseRepeatedStackFrames,
  computeHealthScore,
  computeIssueBurnRate,
  detectIssueVelocity,
  extractEnvironmentBreakdown,
  extractEventContext,
  extractReleaseBreakdown,
  extractTopCrashingFiles,
  formatCodeSnippetCopyText,
  formatCount,
  parseStackTrace,
  severityTone,
  sortIssues,
  statusTone,
  topAppFrame,
} from '../../resources/functions/bughq-issues'
import { bulkUpdateIssueStatus, normalizeIssueEvent, updateIssueStatus } from '../../resources/native/bug-client'
import { buildIssuePromptResponse } from '../../app/Errors/http'

const ROOT = join(import.meta.dir, '../..')

function* descendants(node: STXNode): Generator<STXNode> {
  yield node
  for (const child of node.children) {
    if (typeof child !== 'string')
      yield* descendants(child)
  }
}

// A bound symbol receives its SF Symbol at mount. The live AppKit suite
// verifies the resolved values on every page and in the Settings window.
function expectSymbolBindings(root: STXNode) {
  for (const node of descendants(root)) {
    if (node.props.symbol === 'questionmark.square.dashed')
      expect(node.bindings?.symbol).toBeTruthy()
  }
}

describe('shared BugHQ stack trace parser and AI prompt engine', () => {
  const sampleStack = [
    'RangeError: Resource serialization exceeded the maximum depth',
    '    at resolveValue (~/Code/stacks/storage/framework/core/api/src/resource.ts:142:18)',
    '    at serialize (~/Code/stacks/storage/framework/core/api/src/resource.ts:98:9)',
    '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    'Caused by: TypeError: Circular reference in User',
    '    at formatUser (app/Actions/UserAction.ts:27:4)',
  ].join('\n')

  it('parses exception chains, separates app vs vendor frames, and marks the crash frame', () => {
    const groups = parseStackTrace(sampleStack)
    expect(groups).toHaveLength(2)
    expect(groups[0]?.type).toBe('RangeError')
    expect(groups[0]?.appCount).toBe(2)
    expect(groups[0]?.systemCount).toBe(1)
    expect(groups[0]?.frames[0]?.isCrash).toBe(true)
    expect(groups[0]?.frames[0]?.base).toBe('resource.ts')
    expect(groups[0]?.frames[0]?.line).toBe('142')
    expect(groups[0]?.frames[2]?.isApp).toBe(false)
    expect(groups[1]?.isCause).toBe(true)

    const primary = topAppFrame(groups)
    expect(primary?.func).toBe('resolveValue')
    expect(primary?.line).toBe('142')
  })

  it('parses Python, PHP, Go, and Swift stack frames accurately', () => {
    const py = [
      'Traceback (most recent call last):',
      '  File "/srv/app/views.py", line 42, in handle_order',
      '    return charge(order)',
      '  File "/usr/lib/python3/site-packages/stripe/api.py", line 99, in charge',
      'ValueError: Invalid amount',
    ].join('\n')
    const pyGroups = parseStackTrace(py)
    expect(pyGroups[0]?.type).toBe('ValueError')
    expect(pyGroups[0]?.frames).toHaveLength(2)
    expect(pyGroups[0]?.frames[0]?.base).toBe('views.py')
    expect(pyGroups[0]?.frames[0]?.line).toBe('42')
    expect(pyGroups[0]?.frames[0]?.isApp).toBe(true)
    expect(pyGroups[0]?.frames[1]?.isApp).toBe(false)

    const php = 'RuntimeException: Disk full\n#0 /var/www/app/Order.php(88): OrderService->save()'
    const phpGroups = parseStackTrace(php)
    expect(phpGroups[0]?.frames[0]?.base).toBe('Order.php')
    expect(phpGroups[0]?.frames[0]?.line).toBe('88')
    expect(phpGroups[0]?.frames[0]?.func).toBe('OrderService->save()')

    const go = 'panic: nil pointer\nmain.handleRequest(0x14000102000)\n\t/Users/chris/app/main.go:57 +0x1a'
    const goGroups = parseStackTrace(go)
    expect(goGroups[0]?.frames[0]?.base).toBe('main.go')
    expect(goGroups[0]?.frames[0]?.line).toBe('57')
    expect(goGroups[0]?.frames[0]?.func).toContain('main.handleRequest')

    const swift = 'Fatal error: Unexpectedly found nil\n0   BugHQ  0x0000000104a1b2c0 BugHQ.IssueView.open() + 120 (IssueView.swift:64)'
    const swiftGroups = parseStackTrace(swift)
    expect(swiftGroups[0]?.frames[0]?.base).toBe('IssueView.swift')
    expect(swiftGroups[0]?.frames[0]?.line).toBe('64')
    expect(swiftGroups[0]?.frames[0]?.func).toBe('BugHQ.IssueView.open()')
  })

  it('extracts tags, breadcrumbs, metadata rows, and user context from normalized events', () => {
    const event = normalizeIssueEvent({
      id: 'ev_1',
      timestamp: '2026-12-12T10:00:00.000Z',
      environment: 'production',
      release: '1.4.2',
      stack_trace: sampleStack,
      message: 'Resource serialization exceeded the maximum depth',
      url: 'https://app.example.com/api/users',
      browser: 'Safari 18',
      os: 'macOS 15',
      metadata: JSON.stringify({
        sdk: { name: 'bughq.js', version: '0.3.0' },
        tags: { route: '/api/users', tenant: 'acme' },
        breadcrumbs: [
          { category: 'http', message: 'GET /api/users -> 500', level: 'error', timestamp: '2026-12-12T09:59:59.000Z' },
        ],
      }),
      user_context: JSON.stringify({ id: 'u_9', email: 'dev@example.com' }),
    })

    const ctx = extractEventContext(event)
    expect(ctx.tags).toEqual([
      { key: 'route', value: '/api/users' },
      { key: 'tenant', value: 'acme' },
    ])
    expect(ctx.breadcrumbs).toHaveLength(1)
    expect(ctx.breadcrumbs[0]?.category).toBe('http')
    expect(ctx.userRows).toHaveLength(2)
    expect(ctx.sdkLabel).toBe('bughq.js 0.3.0')
    expect(ctx.metaRows.some(r => r.label === 'Release' && r.value === '1.4.2')).toBe(true)
  })

  it('builds structured AI fix prompts, Claude/Codex CLI commands, and editor deep links', () => {
    const issue = {
      id: 'iss_99',
      title: 'RangeError: Resource serialization exceeded the maximum depth',
      culprit: 'resolveValue (resource.ts:142)',
      errorType: 'RangeError',
      level: 'error',
      status: 'unresolved',
      count: 5,
      firstSeen: '2026-12-04T00:00:00.000Z',
      lastSeen: '2026-12-12T00:00:00.000Z',
    }
    const event = {
      id: 'ev_1',
      timestamp: '2026-12-12T00:00:00.000Z',
      environment: 'production',
      release: '1.4.2',
      stackTrace: sampleStack,
      message: issue.title,
    }

    const prompt = buildAiFixPrompt({
      issue,
      event,
      projectName: 'Stacks',
      projectSlug: 'stacks-56d0ce',
      localPath: '~/Code/stacks',
      issueUrl: 'https://bughq.org/issue/iss_99',
    })
    expect(prompt).toContain('RangeError: Resource serialization exceeded the maximum depth')
    expect(prompt).toContain('Local repo: ~/Code/stacks')
    expect(prompt).toContain('Crashing frame: resolveValue')
    expect(prompt).toContain('https://bughq.org/issue/iss_99')

    const claudeCmd = buildAiCliCommand('claude', { issue, event, localPath: '~/Code/stacks' })
    const codexCmd = buildAiCliCommand('codex', { issue, event, localPath: '~/Code/stacks' })
    expect(claudeCmd.startsWith('cd ~/Code/stacks && claude \'')).toBe(true)
    expect(codexCmd.startsWith('cd ~/Code/stacks && codex \'')).toBe(true)

    expect(buildEditorFileUrl('cursor', 'src/resource.ts', '142', '18', '/Users/dev/stacks'))
      .toBe('cursor://file/Users/dev/stacks/src/resource.ts:142:18')
    expect(buildEditorFileUrl('vscode', '/Users/dev/stacks/src/resource.ts', '142'))
      .toBe('vscode://file/Users/dev/stacks/src/resource.ts:142')
    expect(buildEditorFileUrl('zed', '/Users/chris/Code/stacks/src/resource.ts', '142'))
      .toBe('zed://file/Users/chris/Code/stacks/src/resource.ts:142')

    const enrichedPrompt = buildAiFixPrompt({
      issue,
      event,
      blame: { shortHash: 'a1b2c3d', author: 'Chris', summary: 'refactor serializer', relativeTime: '2h ago' },
      sourceSnippet: {
        displayPath: '~/Code/stacks/src/resource.ts',
        language: 'typescript',
        line: 142,
        lines: [{ number: 141, text: 'if (depth > max)' }, { number: 142, text: 'throw new RangeError()', isError: true }],
      },
    })
    expect(enrichedPrompt).toContain('## Suspect Commit (Exact Line Git Blame)')
    expect(enrichedPrompt).toContain('`a1b2c3d` by Chris')
    expect(enrichedPrompt).toContain('## Crashing Source (~/Code/stacks/src/resource.ts:142)')
    expect(enrichedPrompt).toContain('>  142 | throw new RangeError()')

    const mdReport = buildMarkdownBugReport({ issue, event, issueUrl: 'https://bughq.org/issue/iss_99' })
    expect(mdReport).toContain('### RangeError:')
    expect(mdReport).toContain('| Occurrences | 5 |')

    const curl = buildCurlReplayCommand({
      ...event,
      url: 'https://api.example.com/v1/orders',
      metadata: {
        contexts: {
          request: {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer super-secret-token',
              Cookie: 'session=secret',
            },
            body: { orderId: 42 },
          },
        },
      },
    })
    expect(curl).toContain('curl -X POST')
    expect(curl).toContain('Authorization: <redacted>')
    expect(curl).toContain('Cookie: <redacted>')
    expect(curl).not.toContain('super-secret-token')
    expect(curl).toContain('https://api.example.com/v1/orders')
  })

  it('gives an actionable error when triaging with a read-only key and prefers triageToken when present', async () => {
    const readOnlyProfile = {
      id: 'p1',
      name: 'Stacks',
      url: 'https://bughq.org',
      project: 'stacks',
      readKey: 'bhq_read_abc',
      createdAt: '2026-12-12T00:00:00.000Z',
    }
    function stubFetch(respond: (init?: RequestInit) => Response): typeof fetch {
      return Object.assign(async (_url: string | URL | Request, init?: RequestInit) => respond(init), {
        preconnect() {},
      })
    }
    const failFetch = stubFetch(() => Response.json({ error: 'unauthorized' }, { status: 401 }))
    await expect(updateIssueStatus(readOnlyProfile, 'iss_1', 'resolved', failFetch))
      .rejects.toThrow('Read-only key cannot change status')

    let usedHeader = ''
    const okFetch = stubFetch((init) => {
      usedHeader = String((init?.headers as Record<string, string>)?.Authorization ?? '')
      return Response.json({ ok: true })
    })
    await expect(updateIssueStatus({ ...readOnlyProfile, triageToken: 'pat_triage_123' }, 'iss_1', 'resolved', okFetch))
      .resolves.toBe(true)
    expect(usedHeader).toBe('Bearer pat_triage_123')

    await expect(bulkUpdateIssueStatus(readOnlyProfile, ['iss_1', 'iss_2'], 'resolved', failFetch))
      .rejects.toThrow('Read-only key cannot bulk triage')
    const bulkCount = await bulkUpdateIssueStatus({ ...readOnlyProfile, triageToken: 'pat_triage_123' }, ['iss_1', 'iss_2'], 'resolved', stubFetch(() => Response.json({ updated: 2 })))
    expect(bulkCount).toBe(2)
  })

  it('formats metrics and severity/status tones consistently', () => {
    expect(computeHealthScore(0, 10)).toBe(100)
    expect(computeHealthScore(3, 10)).toBe(73)
    expect(formatCount(12_500)).toBe('12.5k')
    expect(severityTone('fatal').label).toBe('FATAL')
    expect(statusTone('resolved').label).toBe('Resolved')
  })

  it('wires draggable SplitView / SplitPane and shared AI components across native, desktop, and web', () => {
    const macMain = readFileSync(join(ROOT, 'resources/native/desktop/Main.stx'), 'utf8')
    const webviewDesktop = readFileSync(join(ROOT, 'resources/desktop/index.stx'), 'utf8')
    const mobileIssues = readFileSync(join(ROOT, 'resources/native/mobile/Issues.stx'), 'utf8')
    const webAutofix = readFileSync(join(ROOT, 'resources/components/AutofixPanel.stx'), 'utf8')

    expect(macMain).toContain('<SplitView')
    expect(macMain).toContain('autosaveName="bughq-issues-split-v2"')
    expect(macMain).toContain('<BugAiAssist')
    expect(macMain).toContain('<BugStackTrace')
    expect(macMain).toContain('<BugIssueMeta')

    expect(webviewDesktop).toContain('<SplitPane')
    expect(webviewDesktop).toContain('<BugAiAssist')
    expect(webviewDesktop).toContain('<BugStackTrace')
    expect(webviewDesktop).toContain('<BugIssueMeta')

    expect(mobileIssues).toContain('<BugAiAssist')
    expect(mobileIssues).toContain('<BugStackTrace')
    expect(mobileIssues).toContain('<BugIssueMeta')

    expect(webAutofix).toContain('<BugAiAssist')
  })

  it('compiles native macOS Main.stx to Craft IR with SplitView and autosaveName', async () => {
    const compiled = await compileScreenFile(join(ROOT, 'resources/native/desktop/Main.stx'), {
      componentsDir: join(ROOT, 'resources/components'),
    })
    const serialized = JSON.stringify(compiled.document)
    expect(serialized).toContain('"type":"SplitView"')
    expect(serialized).toContain('"autosaveName":"bughq-issues-split-v2"')
    expect(serialized).toContain('"dividerStyle":"thin"')
    expectSymbolBindings(compiled.document.root)
    const nodes = Array.from(descendants(compiled.document.root))
    const panes = nodes.filter(node => node.props.testID === 'workspace')
    expect(panes).toHaveLength(1)
    const children = panes[0]!.children.filter((node): node is STXNode => typeof node !== 'string')
    expect(children.map(node => node.props.testID)).toEqual([
      'workspace-toolbar', 'page-overview', 'page-issues', 'page-hotspots',
      'page-observability', 'page-quotas', 'page-settings',
    ])
  })

  it('retains monitor, quota, editor and settings controls in the shared workspace', async () => {
    const macMain = readFileSync(join(ROOT, 'resources/native/desktop/Main.stx'), 'utf8')
    const settingsCompiled = await compileScreenFile(join(ROOT, 'resources/native/desktop/Settings.stx'), {
      componentsDir: join(ROOT, 'resources/components'),
    })

    // Preserve interactive testIDs required by macOS E2E flows
    for (const id of [
      'topbar-editor-cycle',
      'toggle-add-monitor',
      'new-monitor-name',
      'new-monitor-target',
      'new-monitor-save',
      'fix-nplusone-neon',
      'rule-bots',
      'rule-extensions',
      'rule-localhost',
      'rule-pii',
      'quotas-copy-dsn',
      'quotas-copy-mcp',
      'quotas-copy-sdk',
    ]) {
      expect(macMain).toContain(`testID="${id}"`)
    }

    expect(macMain).not.toContain('\'+ Add Monitor\'')
    expect(macMain).toContain('primaryQuota().summary')
    expectSymbolBindings(settingsCompiled.document.root)
  })

  it('builds structured AI prompt API payloads for GET /api/issues/{issueId}/prompt', () => {
    const payload = buildIssuePromptResponse(
      {
        id: 'iss_55',
        project_id: 'stacks-56d0ce',
        title: 'RangeError: Resource serialization exceeded the maximum depth',
        culprit: 'resolveValue (resource.ts:142)',
        error_type: 'RangeError',
        level: 'error',
        status: 'unresolved',
        count: 9,
      },
      {
        id: 'ev_55',
        timestamp: '2026-12-12T10:00:00.000Z',
        environment: 'production',
        release: '2.1.0',
        stack: sampleStack,
        message: 'Resource serialization exceeded the maximum depth',
      },
      { origin: 'https://bughq.org', projectName: 'Stacks' },
    )
    expect(payload.issue_id).toBe('iss_55')
    expect(payload.issue_url).toBe('https://bughq.org/issue/iss_55')
    expect(payload.prompt).toContain('RangeError')
    expect(payload.claude_command).toContain('claude ')
    expect(payload.codex_command).toContain('codex ')
    expect(payload.top_frame?.func).toBe('resolveValue')
    expect(payload.top_frame?.line).toBe('142')
  })

  it('parses Rust, Ruby, and Zig stack traces with vendor frame classification', () => {
    const rust = parseStackTrace([
      'thread \'main\' panicked at \'index out of bounds\'',
      '   0: bughq_ingest::pipeline::store_event',
      '             at ./src/pipeline.rs:84:13',
      '   1: tokio::runtime::task::raw::poll',
      '             at /Users/chris/.cargo/registry/src/tokio/task.rs:201:9',
    ].join('\n'))
    expect(rust[0]?.frames[0]?.func).toBe('bughq_ingest::pipeline::store_event')
    expect(rust[0]?.frames[0]?.file).toBe('src/pipeline.rs')
    expect(rust[0]?.frames[0]?.line).toBe('84')
    expect(rust[0]?.frames[0]?.isApp).toBe(true)
    expect(rust[0]?.frames[1]?.isApp).toBe(false)

    const ruby = parseStackTrace([
      'NoMethodError: undefined method `id\' for nil:NilClass',
      'app/controllers/orders_controller.rb:88:in `create\'',
      '/usr/local/bundle/gems/actionpack-7.1/lib/action_controller.rb:42:in `dispatch\'',
    ].join('\n'))
    expect(ruby[0]?.frames[0]?.func).toBe('create')
    expect(ruby[0]?.frames[0]?.line).toBe('88')
    expect(ruby[0]?.frames[0]?.isApp).toBe(true)
    expect(ruby[0]?.frames[1]?.isApp).toBe(false)

    const zig = parseStackTrace([
      'error.OutOfMemory',
      '/Users/chris/Code/Home/lang/src/http.zig:142:19: 0x104a1b2c0 in handleRequest (home)',
      '/opt/zig/lib/std/heap.zig:99:5: 0x104a1b000 in alloc (home)',
    ].join('\n'))
    expect(zig[0]?.frames[0]?.func).toBe('handleRequest')
    expect(zig[0]?.frames[0]?.line).toBe('142')
    expect(zig[0]?.frames[0]?.col).toBe('19')
    expect(zig[0]?.frames[0]?.isApp).toBe(true)
    expect(zig[0]?.frames[1]?.isApp).toBe(false)
  })

  it('detects spikes/new issues, extracts release/env breakdowns, and formats Markdown triage digests', () => {
    const now = Date.parse('2026-12-13T18:00:00.000Z')
    const spike = detectIssueVelocity({
      count: 120,
      firstSeen: '2026-12-13T16:00:00.000Z',
      lastSeen: '2026-12-13T17:55:00.000Z',
      status: 'unresolved',
    }, now)
    expect(spike?.kind).toBe('spike')
    expect(spike?.label).toContain('SPIKE')

    const fresh = detectIssueVelocity({
      count: 3,
      firstSeen: '2026-12-13T15:00:00.000Z',
      lastSeen: '2026-12-13T17:00:00.000Z',
      status: 'unresolved',
    }, now)
    expect(fresh?.kind).toBe('new')

    expect(detectIssueVelocity({
      count: 500,
      firstSeen: '2026-12-13T16:00:00.000Z',
      lastSeen: '2026-12-13T17:55:00.000Z',
      status: 'resolved',
    }, now)).toBeNull()

    const events = [
      { id: 'e1', timestamp: '2026-12-13T17:00:00Z', environment: 'production', release: '1.0.2', stackTrace: '', message: '' },
      { id: 'e2', timestamp: '2026-12-13T16:00:00Z', environment: 'production', release: '1.0.2', stackTrace: '', message: '' },
      { id: 'e3', timestamp: '2026-12-13T15:00:00Z', environment: 'staging', release: '1.0.1', stackTrace: '', message: '' },
    ]
    expect(extractReleaseBreakdown(events)).toEqual([
      { label: '1.0.2', count: 2 },
      { label: '1.0.1', count: 1 },
    ])
    expect(extractEnvironmentBreakdown(events)).toEqual([
      { label: 'production', count: 2 },
      { label: 'staging', count: 1 },
    ])

    const digest = buildIssuesDigestMarkdown([
      {
        id: 'iss_1',
        title: 'TypeError: Cannot read properties of undefined',
        culprit: 'checkout.ts:44',
        errorType: 'TypeError',
        level: 'fatal',
        status: 'unresolved',
        count: 42,
        firstSeen: '2026-12-13T16:00:00.000Z',
        lastSeen: '2026-12-13T17:50:00.000Z',
      },
    ], { projectName: 'BugHQ', baseUrl: 'https://bughq.org', filterLabel: 'unresolved' })
    expect(digest).toContain('## BugHQ Triage Digest (BugHQ)')
    expect(digest).toContain('https://bughq.org/issue/iss_1')
    expect(digest).toContain('| FATAL |')
  })

  it('sorts by velocity, extracts crashing file hotspots, formats snippet copy text, and builds agy CLI + recent commits AI prompts', () => {
    const now = Date.parse('2026-12-13T18:00:00.000Z')
    const olderBig = {
      id: 'iss_old',
      title: 'Old steady error',
      culprit: 'handleAuth (app/Actions/Auth.ts:12)',
      errorType: 'AuthError',
      level: 'error',
      status: 'unresolved',
      count: 200,
      firstSeen: '2026-11-01T00:00:00.000Z',
      lastSeen: '2026-12-10T00:00:00.000Z',
    }
    const freshSpike = {
      id: 'iss_spike',
      title: 'Spiking checkout crash',
      culprit: 'chargeCard (app/Actions/Checkout.ts:88)',
      errorType: 'PaymentError',
      level: 'fatal',
      status: 'unresolved',
      count: 60,
      firstSeen: '2026-12-13T17:00:00.000Z',
      lastSeen: '2026-12-13T17:58:00.000Z',
    }
    expect(computeIssueBurnRate(freshSpike, now)).toBeGreaterThan(computeIssueBurnRate(olderBig, now))
    expect(sortIssues([olderBig, freshSpike], 'velocity', now)[0]?.id).toBe('iss_spike')
    expect(sortIssues([olderBig, freshSpike], 'count', now)[0]?.id).toBe('iss_old')

    const files = extractTopCrashingFiles([olderBig, freshSpike])
    expect(files[0]?.base).toBe('Auth.ts')
    expect(files[0]?.line).toBe('12')
    expect(files[1]?.base).toBe('Checkout.ts')
    expect(files[1]?.line).toBe('88')

    const agyCmd = buildAiCliCommand('agy', { issue: freshSpike, localPath: '~/Code/Apps/bughq' })
    expect(agyCmd).toContain('cd ~/Code/Apps/bughq && agy ')

    const promptWithHistory = buildAiFixPrompt({
      issue: freshSpike,
      recentCommits: [
        { shortHash: 'abc1234', author: 'Chris', summary: 'switch stripe idempotency key', relativeTime: '1h ago' },
      ],
    })
    expect(promptWithHistory).toContain('## Recent Commits Touching This File')
    expect(promptWithHistory).toContain('`abc1234` (Chris, 1h ago): switch stripe idempotency key')

    const copyText = formatCodeSnippetCopyText({
      displayPath: '~/Code/Apps/bughq/app/Actions/Checkout.ts',
      line: 88,
      lines: [
        { number: 87, text: 'const fee = calc()' },
        { number: 88, text: 'throw new PaymentError()', isError: true },
      ],
    })
    expect(copyText).toContain('// ~/Code/Apps/bughq/app/Actions/Checkout.ts:88')
    expect(copyText).toContain('>   88 | throw new PaymentError()')
  })

  it('memoizes stack trace & event context parsing and folds consecutive recursive frames', () => {
    const recursiveStack = [
      'RangeError: Maximum call stack size exceeded',
      '    at resolveValue (/app/src/resource.ts:325:53)',
      '    at resolveValue (/app/src/resource.ts:346:24)',
      '    at resolveValue (/app/src/resource.ts:346:24)',
      '    at resolveValue (/app/src/resource.ts:346:24)',
      '    at renderResponse (/app/src/handler.ts:12:4)',
    ].join('\n')

    const first = parseStackTrace(recursiveStack, 'RangeError', 'Maximum call stack size exceeded')
    const second = parseStackTrace(recursiveStack, 'RangeError', 'Maximum call stack size exceeded')
    expect(second).toBe(first)

    const collapsed = collapseRepeatedStackFrames(first[0]?.frames ?? [])
    expect(collapsed).toHaveLength(3)
    expect(collapsed[0]?.isCrash).toBe(true)
    expect(collapsed[0]?.repeatCount).toBe(1)
    expect(collapsed[1]?.line).toBe('346')
    expect(collapsed[1]?.repeatCount).toBe(3)
    expect(collapsed[2]?.func).toBe('renderResponse')
    expect(collapsed[2]?.repeatCount).toBe(1)

    const ev = {
      id: 'ev_memo_1',
      timestamp: '2026-12-23T10:00:00Z',
      environment: 'production',
      release: 'v1.0.0',
      stackTrace: recursiveStack,
      message: 'boom',
      metadata: { tags: { env: 'prod' } },
    }
    expect(extractEventContext(ev)).toBe(extractEventContext(ev))
  })
})
