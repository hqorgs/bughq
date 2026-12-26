import { mountNativeScreen } from '@stacksjs/stx/native/testing'
import { beforeAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { craft, stacks, stx } from './besting'

const ROOT = resolve(import.meta.dir, '../..')
const E2E_OUT_DIR = join(ROOT, 'storage/framework/desktop/macos-e2e')
const E2E_APP_PATH = join(E2E_OUT_DIR, 'BugHQ.app')

function totalDirBytes(dir: string): number {
  let sum = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory())
      sum += totalDirBytes(full)
    else
      sum += statSync(full).size
  }
  return sum
}

describe.skipIf(process.platform !== 'darwin')('BugHQ Native macOS E2E (Craft AppKit + Home runtime)', () => {
  beforeAll(async () => {
    const needsBuild = process.env.BUGHQ_E2E_REBUILD === '1'
      || !existsSync(join(E2E_APP_PATH, 'Contents/MacOS/BugHQ'))
      || !existsSync(join(E2E_APP_PATH, 'Contents/MacOS/craft-runtime'))
    if (!needsBuild)
      return
    const build = Bun.spawn(
      ['bun', 'scripts/build-desktop-home.ts', '--distribution', 'development', '--test-driver', '--output-dir', E2E_OUT_DIR],
      { cwd: ROOT, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, CRAFT_TEST_DRIVER: '1' } },
    )
    const [code, stdout, stderr] = await Promise.all([
      build.exited,
      new Response(build.stdout).text(),
      new Response(build.stderr).text(),
    ])
    if (code !== 0) {
      throw new Error(`build-desktop-home.ts (--test-driver) failed (exit ${code}):\n${stdout}\n${stderr}`)
    }
  }, 150_000)

  it('compiles Main.stx and Settings.stx cleanly via besting stx.compileScreen', async () => {
    const main = await stx.compileScreen(join(ROOT, 'resources/native/desktop/Main.stx'), {
      componentsDir: join(ROOT, 'resources/components'),
      platform: 'macos',
    })
    main
      .assertNoErrors()
      .assertHasComponent('SplitView')
      .assertHasProp('autosaveName', 'bughq-issues-split-v2')
      .assertHasProp('testID', 'issues-split')

    const settings = await stx.compileScreen(join(ROOT, 'resources/native/desktop/Settings.stx'), {
      componentsDir: join(ROOT, 'resources/components'),
      platform: 'macos',
    })
    settings.assertNoErrors()
  }, 15_000)

  it('shows sidebar shortcuts only while Command is held', async () => {
    const source = await Bun.file(join(E2E_APP_PATH, 'Contents/Resources/native-screen.js')).text()
    let menus: unknown
    const screen = mountNativeScreen(source, 'Main', {
      platform: 'macos',
      capabilities: ['desktop'],
      native: (module, method, args) => {
        if (module === 'Desktop' && method === 'setMenus')
          menus = args[0]
        return {}
      },
      api: () => ({}),
    })
    try {
      const hints = () => screen.texts().filter(text => text.includes('⌘')).sort()
      await screen.waitFor(() => !!screen.byTestID('nav-overview'), 'sidebar')
      expect(menus).toMatchObject([
        {
          label: 'View',
          items: expect.arrayContaining([
            expect.objectContaining({ id: 'toggle-toolbar', shortcut: 'ctrl+cmd+s' }),
            expect.objectContaining({ id: 'layout-left', checked: true }),
            expect.objectContaining({ id: 'back', shortcut: 'cmd+[' }),
            expect.objectContaining({ id: 'forward', shortcut: 'cmd+]' }),
          ]),
        },
        {
          label: 'Go',
          items: expect.arrayContaining([
            ...['overview', 'issues', 'hotspots', 'observability', 'quotas'].map((page, i) =>
              expect.objectContaining({ id: 'nav-' + page, shortcut: 'cmd+' + (i + 1) })),
            expect.objectContaining({ id: 'switcher', shortcut: 'cmd+k' }),
          ]),
        },
      ])
      expect(hints()).toEqual([])
      screen.craftEvent('craftModifierKeys', { shift: true })
      await screen.settle()
      expect(hints()).toEqual([])
      screen.craftEvent('craftModifierKeys', { command: true })
      await screen.waitFor(() => hints().length === 7, 'Command hints')
      expect(hints()).toEqual(['⌘,', '⌘1', '⌘2', '⌘3', '⌘4', '⌘5', '⌘K'])
      screen.craftEvent('craftDesktopCommand', { id: 'nav-hotspots' })
      await screen.waitFor(() => !!screen.byTestID('page-hotspots'), 'keyboard navigation')
      screen.craftEvent('craftModifierKeys', { command: false })
      await screen.waitFor(() => hints().length === 0, 'hidden hints')
      expect(screen.mutationErrors).toEqual([])
    }
    finally {
      screen.unmount()
    }
  }, 15_000)

  it('produces a compact pure-Craft + Home BugHQ.app bundle (< 30 MB, zero Bun, zero WebKit)', () => {
    expect(existsSync(E2E_APP_PATH)).toBe(true)
    const sidebar = join(E2E_APP_PATH, 'Contents/Resources/sidebar')
    const icons = ['overview', 'issues', 'hotspots', 'observability', 'quotas', 'workspaces', 'connect', 'discovery', 'editor-ai', 'general']
    expect(readdirSync(sidebar).sort()).toEqual(icons.map(id => id + '.svg').sort())
    const totalMb = totalDirBytes(E2E_APP_PATH) / (1024 * 1024)
    const agentMb = statSync(join(E2E_APP_PATH, 'Contents/MacOS/BugHQ')).size / (1024 * 1024)
    const hostMb = statSync(join(E2E_APP_PATH, 'Contents/MacOS/craft-runtime')).size / (1024 * 1024)
    const agentBundle = join(E2E_APP_PATH, 'Contents/Resources/launcher.bundle.js.zst')
    expect(existsSync(agentBundle), 'built with the thin fallback launcher: get home, then rerun with BUGHQ_E2E_REBUILD=1').toBe(true)
    const bundleKb = statSync(agentBundle).size / 1024

    // `home` is one binary for the runtime and the compiler, about 20 MB.
    expect(totalMb).toBeLessThan(30)
    expect(agentMb).toBeLessThan(22)
    expect(hostMb).toBeLessThan(6.5)
    expect(bundleKb).toBeLessThan(40)
  })

  it('verifies home /native/session launch-token security, fast scan cache, git blame, and capabilities E2E', async () => {
    const agent = await craft.probeAgent({ appPath: E2E_APP_PATH, timeout: 15_000 })
    try {
      // Unauthenticated requests must be rejected
      await agent.assertRejectsUnauthenticated('/__desktop/local-projects')
      await agent.assertRejectsUnauthenticated('/__desktop/capabilities')

      // Capabilities endpoint detects editors, AI CLIs, and macOS terminal
      const caps = await agent.get<{ editors: string[], aiClis: string[], terminal: string }>('/__desktop/capabilities')
      expect(caps.status).toBe(200)
      expect(Array.isArray(caps.body.editors)).toBe(true)
      expect(Array.isArray(caps.body.aiClis)).toBe(true)
      expect(['ghostty', 'warp', 'iterm', 'terminal']).toContain(caps.body.terminal)

      // Source snippet returns highlighted TypeScript + exact-line git blame + git branch/dirty context
      const snip = await agent.post<{
        found: boolean
        snippet: {
          language: string
          line: number
          lines: Array<{ number: number, isError?: boolean, tokens: unknown[] }>
          blame?: { shortHash: string, author: string, summary: string }
          git?: { branch: string, dirty: boolean }
        }
      }>('/__desktop/source/snippet', {
        file: 'app/Desktop/local-source.ts',
        line: 170,
        localPath: ROOT,
        contextLines: 5,
      })
      expect(snip.status).toBe(200)
      expect(snip.body.found).toBe(true)
      expect(snip.body.snippet.language).toBe('typescript')
      expect(snip.body.snippet.lines.length).toBeGreaterThanOrEqual(5)
      expect(snip.body.snippet.lines.some(l => l.isError && l.number === 170)).toBe(true)
      expect(snip.body.snippet.blame?.shortHash.length).toBeGreaterThanOrEqual(5)
      expect(snip.body.snippet.git?.branch.length).toBeGreaterThan(0)

      // Inline suspect commit diff endpoint returns unified diff lines for valid commit hashes
      const blameHash = (snip.body.snippet as any).blame?.hash as string | undefined
      if (blameHash && !/^0+$/.test(blameHash)) {
        const diffRes = await agent.post<{ found: boolean, commit?: { shortHash: string, lines: unknown[] } }>('/__desktop/source/commit', {
          file: 'app/Desktop/local-source.ts',
          hash: blameHash,
          localPath: ROOT,
        })
        expect(diffRes.status).toBe(200)
        expect(diffRes.body.found).toBe(true)
        expect(diffRes.body.commit?.lines.length).toBeGreaterThan(0)
      }

      // Security boundary: .env and path traversal must be refused
      const envProbe = await agent.post('/__desktop/source/snippet', { file: '.env', line: 1, localPath: ROOT })
      expect(envProbe.status).toBe(404)
      const traversalProbe = await agent.post('/__desktop/source/snippet', { file: '../../etc/passwd', line: 1, localPath: ROOT })
      expect(traversalProbe.status).toBe(404)

      // AI terminal launch validates required prompt
      const badLaunch = await agent.post('/__desktop/ai/launch', { tool: 'claude', prompt: '' })
      expect(badLaunch.status).toBe(400)

      // Warm local-projects request returns quickly from cache
      const t0 = Date.now()
      const projects = await agent.get<{ profiles: unknown[], scanRoots: string[] }>('/__desktop/local-projects')
      expect(projects.status).toBe(200)
      expect(Array.isArray(projects.body.profiles)).toBe(true)
      const t1 = Date.now()
      const projectsWarm = await agent.get<{ profiles: unknown[] }>('/__desktop/local-projects')
      expect(projectsWarm.status).toBe(200)
      expect(Date.now() - t1).toBeLessThan(250)
      expect(t1 - t0).toBeGreaterThanOrEqual(0)
    }
    finally {
      await agent.close()
    }
  }, 30_000)

  it('launches live BugHQ.app, authorizes native session cleanly, drags SplitView, inspects highlighted source + blame, and triages issues E2E', async () => {
    const nowIso = new Date().toISOString()
    const recentIso = new Date(Date.now() - 15 * 60_000).toISOString()

    // In-memory mock BugHQ API representing real production issues & triage mutations
    const issuesState: Array<Record<string, any>> = [
      {
        id: 'iss_range',
        title: 'RangeError: Resource serialization exceeded the maximum depth',
        culprit: 'readGitBlameLine (app/Desktop/local-source.ts:170)',
        error_type: 'RangeError',
        level: 'fatal',
        status: 'unresolved',
        count: 84,
        first_seen: recentIso,
        last_seen: nowIso,
        snoozed_until: null,
        priority: 'high',
        assignee_email: 'chris@bughq.org',
        sparkline: [0, 0, 1, 3, 5, 8, 12, 6, 18, 22, 14, 9],
      },
      {
        id: 'iss_sql',
        title: 'PostgresError: connection pool exhausted',
        culprit: 'queryOrders (app/Actions/OrderIndex.ts:42)',
        error_type: 'PostgresError',
        level: 'error',
        status: 'unresolved',
        count: 14,
        first_seen: '2026-12-01T10:00:00.000Z',
        last_seen: recentIso,
        snoozed_until: null,
        priority: 'medium',
        sparkline: [1, 1, 0, 2, 1, 2, 1, 0, 2, 1, 2, 1],
      },
    ]
    const commentsByIssue: Record<string, Array<{ id: string, author_email: string, body: string, created_at: string }>> = {
      iss_range: [
        { id: 'c_init', author_email: 'chris@bughq.org', body: 'Investigating depth guard in serializer', created_at: recentIso },
      ],
    }

    const eventsByIssue: Record<string, any[]> = {
      iss_range: [
        {
          id: 'ev_range_1',
          timestamp: nowIso,
          environment: 'production',
          release: '1.0.0',
          message: 'Resource serialization exceeded the maximum depth',
          url: 'https://bughq.org/api/issues/iss_range',
          stack: [
            'RangeError: Resource serialization exceeded the maximum depth',
            `    at readGitBlameLine (${join(ROOT, 'app/Desktop/local-source.ts')}:170:12)`,
            `    at readLocalSourceSnippet (${join(ROOT, 'app/Desktop/local-source.ts')}:241:19)`,
            '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
          ].join('\n'),
          metadata: {
            tags: { runtime: 'home', region: 'us-west-2' },
            breadcrumbs: [
              { category: 'http', message: 'GET /api/projects/bughq/issues -> 200', level: 'info', timestamp: recentIso },
              { category: 'ui', message: 'Opened issue iss_range', level: 'info', timestamp: nowIso },
            ],
          },
        },
        {
          id: 'ev_range_2',
          timestamp: recentIso,
          environment: 'staging',
          release: '0.9.9',
          message: 'Resource serialization exceeded the maximum depth',
          url: 'https://staging.bughq.org/api/issues/iss_range',
          stack: [
            'RangeError: Resource serialization exceeded the maximum depth',
            `    at readGitBlameLine (${join(ROOT, 'app/Desktop/local-source.ts')}:170:12)`,
          ].join('\n'),
        },
      ],
      iss_sql: [
        {
          id: 'ev_sql_1',
          timestamp: recentIso,
          environment: 'staging',
          release: '0.9.9',
          message: 'connection pool exhausted',
          stack: 'PostgresError: connection pool exhausted\n    at queryOrders (app/Actions/OrderIndex.ts:42:5)',
        },
      ],
    }

    const ingestRulesState: Record<string, unknown> = {
      filter_bots: true,
      filter_extensions: true,
      filter_localhost: false,
      filter_legacy_browsers: false,
      pii_scrubbing: true,
      spike_limit_per_min: 0,
      sample_rate: 1,
    }
    const cronMonitorsState = [
      { id: 'cm_1', slug: 'nightly-billing', name: 'Nightly Billing', schedule: '0 2 * * *', status: 'ok', computed_status: 'ok' },
    ]
    const uptimeMonitorsState = [
      { id: 'um_1', name: 'BugHQ API', url: 'https://bughq.org/health', status: 'up', last_latency_ms: 38 },
    ]

    await stacks.withServer({
      fetch: async (req) => {
        const url = new URL(req.url)
        if (url.pathname === '/health')
          return Response.json({ ok: true })
        if (url.pathname === '/api/v1/usage')
          return Response.json({ meters: [{ label: 'Monthly Events', used: 98, limit: 10000 }] })
        if (url.pathname === '/api/projects/bughq-e2e/issues')
          return Response.json({ issues: issuesState })
        if (url.pathname === '/api/projects/bughq-e2e/performance') {
          return Response.json({
            summary: { count: 42, p50Ms: 110, p75Ms: 240, p95Ms: 420, p99Ms: 680, apdex: 0.94, errorRatePct: 1.2, webVitals: { lcpP75: 1850, inpP75: 95, clsP75: 0.03, ttfbP75: 120 } },
            transactions: [{ id: 'tx_1', trace_id: 'tr_1', name: 'POST /api/checkout', op: 'http.server', duration_ms: 420, status: 'ok' }],
            n_plus_one: [{ query: 'SELECT * FROM items WHERE order_id = ?', count: 14, totalDurationMs: 185 }],
          })
        }
        if (url.pathname === '/api/projects/bughq-e2e/ingest-rules') {
          if (req.method === 'PATCH') {
            const patch = await req.json().catch(() => ({})) as Record<string, unknown>
            Object.assign(ingestRulesState, patch)
            return Response.json({ rules: ingestRulesState })
          }
          return Response.json({ rules: ingestRulesState })
        }
        if (url.pathname === '/api/projects/bughq-e2e/cron-monitors') {
          if (req.method === 'POST') {
            const body = await req.json().catch(() => ({})) as { slug?: string, name?: string, schedule?: string }
            const created = { id: `cm_${Date.now()}`, slug: body.slug || 'custom', name: body.name || 'Custom Cron', schedule: body.schedule || '0 * * * *', status: 'ok', computed_status: 'ok' }
            cronMonitorsState.push(created)
            return Response.json({ monitor: created }, { status: 201 })
          }
          return Response.json({ monitors: cronMonitorsState })
        }
        if (url.pathname === '/api/projects/bughq-e2e/uptime-monitors') {
          if (req.method === 'POST') {
            const body = await req.json().catch(() => ({})) as { name?: string, url?: string }
            const created = { id: `um_${Date.now()}`, name: body.name || 'Custom Endpoint', url: body.url || 'https://bughq.org', status: 'up', last_latency_ms: 41 }
            uptimeMonitorsState.push(created)
            return Response.json({ monitor: created }, { status: 201 })
          }
          return Response.json({ monitors: uptimeMonitorsState })
        }
        if (url.pathname.match(/^\/api\/projects\/bughq-e2e\/uptime-monitors\/[^/]+\/check$/) && req.method === 'POST') {
          return Response.json({ status: 'up', latency_ms: 27 })
        }
        if (url.pathname === '/api/projects/bughq-e2e/replays') {
          return Response.json({
            replays: [{ id: 'rp_1', session_id: 'sess_e2e', url: '/checkout', duration_ms: 45000, error_count: 1, rage_clicks: 2, dead_clicks: 1 }],
          })
        }
        if (url.pathname === '/api/projects/bughq-e2e/feedback') {
          return Response.json({
            feedback: [{ id: 'fb_1', name: 'Alex', email: 'alex@example.com', message: 'Checkout button froze on Safari', created_at: recentIso }],
          })
        }
        const commentsMatch = url.pathname.match(/^\/api\/issues\/([^/]+)\/comments$/)
        if (commentsMatch) {
          const id = decodeURIComponent(commentsMatch[1]!)
          if (req.method === 'POST') {
            const body = await req.json().catch(() => ({})) as { body?: string }
            const created = { id: `c_${Date.now()}`, author_email: 'chris@bughq.org', body: String(body.body || ''), created_at: nowIso }
            commentsByIssue[id] = [...(commentsByIssue[id] ?? []), created]
            return Response.json({ ok: true, comment: created }, { status: 201 })
          }
          return Response.json({ comments: commentsByIssue[id] ?? [] })
        }
        const showMatch = url.pathname.match(/^\/api\/issues\/([^/]+)$/)
        if (showMatch) {
          const id = decodeURIComponent(showMatch[1]!)
          const issue = issuesState.find(i => i.id === id)
          if (!issue)
            return Response.json({ error: 'Not found' }, { status: 404 })
          if (req.method === 'PATCH') {
            const body = await req.json().catch(() => ({})) as { priority?: string, assignee_email?: string | null }
            if (body.priority)
              issue.priority = body.priority
            if ('assignee_email' in body)
              issue.assignee_email = body.assignee_email
            return Response.json({ ok: true, issue })
          }
          return Response.json({ issue, events: eventsByIssue[id] ?? [] })
        }
        const statusMatch = url.pathname.match(/^\/api\/projects\/[^/]+\/issues\/([^/]+)\/status$/)
        if (statusMatch && req.method === 'POST') {
          const id = decodeURIComponent(statusMatch[1]!)
          const issue = issuesState.find(i => i.id === id)
          if (!issue)
            return Response.json({ error: 'Not found' }, { status: 404 })
          const body = await req.json().catch(() => ({})) as { status?: string, snooze?: string | null }
          if ('snooze' in body) {
            issue.snoozed_until = body.snooze ? new Date(Date.now() + 86_400_000).toISOString() : null
            issue.status = 'unresolved'
            return Response.json({ ok: true, snoozed_until: issue.snoozed_until })
          }
          if (body.status) {
            issue.status = body.status
            issue.snoozed_until = null
          }
          return Response.json({ ok: true, status: issue.status })
        }
        return Response.json({ error: 'not found' }, { status: 404 })
      },
    }, async (mockApi) => {
      // Seed the isolated E2E app's Application Support dir + XDG stacks registry so
      // BugHQ connects deterministically to our mockApi + BugHQ's real local repo.
      const sandboxDir = mkdtempSync(join(tmpdir(), 'bughq-e2e-live-'))
      const appName = `BugHQE2E-${process.pid}-${Date.now().toString(36)}`
      const dataDir = join(homedir(), 'Library/Application Support', appName)
      const stacksConfigDir = join(sandboxDir, 'stacks')
      mkdirSync(dataDir, { recursive: true })
      mkdirSync(stacksConfigDir, { recursive: true })
      writeFileSync(join(dataDir, 'desktop-settings.json'), JSON.stringify({
        autoScan: false,
        scanRoots: [ROOT],
        refreshIntervalSec: 0,
      }))
      writeFileSync(join(dataDir, 'profiles.json'), JSON.stringify({
        activeId: 'e2e-bughq',
        profiles: [{
          id: 'e2e-bughq',
          name: 'BugHQ E2E',
          url: mockApi.url,
          project: 'bughq-e2e',
          readKey: 'bhq_e2e_test_token',
          localPath: ROOT,
          updatedAt: nowIso,
        }],
      }))
      writeFileSync(join(stacksConfigDir, 'hq-desktop.json'), JSON.stringify({
        projects: [{
          name: 'BugHQ E2E',
          localPath: ROOT,
          bughq: { url: mockApi.url, project: 'bughq-e2e', readKey: 'bhq_e2e_test_token' },
        }],
      }))

      // Use a dedicated ephemeral port in a scratch manifest so this test never collides with a running /Applications/BugHQ.app
      const portProbe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') })
      const agentPort = portProbe.port ?? 47941
      portProbe.stop(true)

      const manifestPath = join(sandboxDir, 'desktop-agent.json')
      const packaged = await Bun.file(join(E2E_APP_PATH, 'Contents/Resources/desktop-agent.json')).json()
      expect(packaged.hostArguments).toContain('18,18')
      writeFileSync(manifestPath, JSON.stringify({
        ...packaged,
        appName,
        bundleId: 'org.bughq.app.e2e',
        host: join(E2E_APP_PATH, 'Contents/MacOS/craft-runtime'),
        nativeBundle: join(E2E_APP_PATH, 'Contents/Resources/native-screen.js'),
        port: agentPort,
        appRoutes: false,
      }))

      // Clear isolated E2E UserDefaults suite before each run so tests start deterministically
      Bun.spawnSync(['defaults', 'delete', 'org.bughq.app.e2e'], { stdout: 'ignore', stderr: 'ignore' })

      try {
        await craft.withApp({
          appPath: E2E_APP_PATH,
          timeout: 20_000,
          requireSession: true,
          env: {
            STACKS_DESKTOP_AGENT_MANIFEST: manifestPath,
            XDG_CONFIG_HOME: sandboxDir,
          },
        }, async (app) => {
          // 1. Native session MUST succeed (no "Could not connect to the app" alert!) and pure AppKit (0 WebViews)
          app
            .assertPureNative()
            .assertNoSessionError()
            .assertNoErrors()

          await app.setAppearance('light')
          await app.waitForNode('workspace')
          await app.waitUntil(() => String(app.node('workspace')?.style?.backgroundColor).startsWith('color(display-p3 0.992 0.992 0.992'), 'light pane')
          // 2. Overview hydrates live mock issues via the home local discovery + API
          await app.waitForText('BugHQ E2E')
          await app.waitForText('RangeError: Resource serialization exceeded the maximum depth')

          const frame = (id: string) => app.node(id)?.windowFrame?.map(Math.round)
          /** What a sidebar row draws: the shared shell gives its parts no test IDs of their own. */
          const inRow = (id: string) => {
            const [x, y, width, height] = frame(id)!
            return app.nodes().filter((node) => {
              const [left, top] = node.windowFrame ?? []
              return node.visible && left > x && left < x + width && top > y && top < y + height
            })
          }
          expect(frame('sidebar')).toEqual([0, 0, 240, 760])
          expect(frame('nav-overview')).toEqual([10, 76, 220, 30])
          // The active row casts its shadow outside the navigation bounds.
          expect(app.node('sidebar-navigation')?.style?.overflow).toBe('visible')
          for (const id of ['overview', 'issues', 'hotspots', 'observability', 'quotas'])
            expect(inRow('nav-' + id).map(node => node.windowFrame?.slice(2).map(Math.round))).toContainEqual([20, 16])
          const lightShadows = app.node('workspace')?.style?.boxShadow
          expect(lightShadows).toMatchObject([
            { spreadDistance: 0.5, blendMode: 'normal' },
            { blurRadius: 10 },
            { inset: true, spreadDistance: 0.5 },
            { inset: true, offsetX: -0.5, offsetY: -0.5 },
            { inset: true, offsetX: 0.5, offsetY: 0.5 },
            { inset: true },
            { inset: true },
          ])
          expect(frame('workspace')).toEqual([240, 8, 932, 744])
          expect(frame('workspace-toolbar')).toEqual([240, 8, 932, 34])
          // The real keyboard counts too: a hint takes the badge's place for as long as someone holds Command.
          await app.waitUntil(() => !inRow('sidebar').some(node => node.value?.includes('⌘')), 'no shortcut hints')
          await app.waitUntil(() => inRow('nav-issues').some(node => node.value === '2'), 'issue count badge')
          const lightBackground = app.node('workspace')?.style?.backgroundColor

          // A floating project picker leaves the navigation and pane at their original coordinates.
          const sidebarFrames = () => ['project-switcher', 'nav-overview', 'nav-issues', 'nav-quotas', 'workspace'].map(frame)
          const resting = sidebarFrames()
          await app.press('project-switcher')
          await app.waitForNode('project-switcher-input')
          expect(frame('project-switcher-panel')?.slice(0, 3)).toEqual([10, 78, 236])
          expect(frame('project-switcher-dismiss')).toEqual([0, 0, 1180, 760])
          expect(sidebarFrames()).toEqual(resting)
          await app.fill('project-switcher-input', 'not-a-project')
          await app.waitForText('No matching projects')
          expect(sidebarFrames()).toEqual(resting)
          await app.sendAction({ action: 'escape', window: 'main' })
          await app.waitUntil(() => !app.node('project-switcher-panel'), 'Escape closes project picker')
          await app.sendAction({ action: 'command', id: 'switcher', window: 'main' })
          await app.waitForNode('project-switcher-input')
          expect(app.node('project-switcher-input')?.value ?? '').toBe('')
          await app.press('project-switcher-dismiss')
          await app.waitUntil(() => !app.node('project-switcher-panel'), 'outside click closes project picker')
          expect(sidebarFrames()).toEqual(resting)

          // Every section uses the same chrome, even at the minimum window size.
          await app.resize(920, 580)
          await app.waitUntil(() => frame('workspace')?.[2] === 672, 'minimum workspace width')
          const narrow = sidebarFrames()
          await app.press('project-switcher')
          await app.waitForNode('project-switcher-input')
          expect(sidebarFrames()).toEqual(narrow)
          await app.fill('project-switcher-input', 'BugHQ E2E')
          await app.waitForNode('switch-project-e2e-bughq')
          await app.press('switch-project-e2e-bughq')
          await app.waitUntil(() => !app.node('project-switcher-panel'), 'project selection dismisses picker')
          expect(sidebarFrames()).toEqual(narrow)
          for (const section of ['issues', 'hotspots', 'observability', 'quotas', 'overview']) {
            await app.press('nav-' + section)
            await app.waitForNode('page-' + section)
            expect(frame('workspace')).toEqual([240, 8, 672, 564])
            expect(frame('workspace-toolbar')).toEqual([240, 8, 672, 34])
            expect(frame('page-' + section)?.slice(0, 2)).toEqual([240, 42])
            expect(JSON.stringify(app.nodes())).not.toContain('questionmark.square.dashed')
          }
          await app.resize(1180, 760)
          await app.press('hide-sidebar')
          await app.waitForNode('show-sidebar')
          expect(frame('workspace')).toEqual([8, 8, 1164, 744])
          await app.press('show-sidebar')
          await app.waitForNode('sidebar')

          // 3. Navigate to Issues and verify draggable CraftMacSplit (vertical divider)
          await app.press('nav-issues')
          const splitNode = await app.waitForNode('issues-split')
          expect(splitNode.nativeClass).toBe('CraftMacSplit')
          expect(splitNode.paneSizes?.length).toBe(2)

          const afterNarrow = await app.dragSplit('issues-split', 320)
          expect(afterNarrow.length).toBe(2)
          expect(Math.abs(afterNarrow[0]! - 320)).toBeLessThan(20)

          // All status filters and sort controls fit the narrow list. Bulk actions stay in the toolbar.
          const statusScroll = await app.sendAction({ action: 'scroll', target: 'issues-status-scroll', x: 240 }) as { ok: boolean, x: number }
          expect(statusScroll.ok).toBe(true)
          expect(statusScroll.x).toBe(0)
          const tools = frame('issues-tools')!
          const sort = frame('sort-toggle')!
          expect(sort[0]! + sort[2]!).toBeLessThanOrEqual(tools[0]! + tools[2]!)
          expect(frame('copy-digest')?.[1]).toBeLessThan(42)
          expect(frame('resolve-visible')?.[1]).toBeLessThan(42)

          const afterWide = await app.dragSplit('issues-split', 520)
          expect(afterWide.length).toBe(2)
          expect(Math.abs(afterWide[0]! - 520)).toBeLessThan(20)
          expect(afterWide[0]!).toBeGreaterThan(afterNarrow[0]! + 120)

          // 4. Open first issue and verify the AI Team panel, Stack Trace, local source snippet, git blame, commit diff, clickable recent events, and releases!
          await app.press('issue-row-iss_range')
          await app.waitForText('AI Team')
          await app.waitForText('Copy Prompt')
          // BugHQ's crimson stands in for Ivory Gallery's blue accent.
          expect(app.node('btn-resolve')?.style?.backgroundColor).toBe('color(display-p3 0.80 0.17 0.16)')
          await app.waitForText('Fix with ')
          await app.waitForText('Stack Trace')
          await app.waitForText('Releases & Environments')
          await app.waitForText('local-source.ts:170')
          await app.waitForText('1/2')

          // Returning to the live split preserves the inspector and divider position.
          await app.press('nav-overview')
          await app.waitForNode('page-overview')
          await app.press('nav-issues')
          await app.waitForText('Copy Prompt')
          expect(app.node('issues-split')?.paneSizes).toEqual(afterWide)
          await app.press('close-issue')
          await app.waitForText('Select an issue to inspect')
          await app.press('issue-row-iss_range')
          await app.waitForText('1/2')
          await app.waitForText('Copy Prompt')

          // Verify zero broken SF symbols (questionmark.square.dashed) and the peer review council opens and closes
          const mainNodes = app.snapshot()?.windows?.[0]?.nodes ?? []
          expect(JSON.stringify(mainNodes)).not.toContain('questionmark.square.dashed')
          await app.press('ai-crosscheck-toggle')
          await app.waitForNode('ai-council-panel')
          await app.press('ai-crosscheck-toggle')
          await app.waitUntil(() => !app.node('ai-council-panel'), 'closed council panel')

          // Wait for async local source snippet + git blame bar, then toggle inline suspect commit diff preview
          await app.waitForNode('commit-diff-toggle')
          await app.press('commit-diff-toggle')
          await app.waitForText('Hide Diff')
          await app.press('commit-diff-toggle')

          // Click second occurrence in Recent Events -> Event Stepper jumps to Event 2 of 2
          await app.press('recent-event-ev_range_2')
          await app.waitForText('2/2')

          // Test priority update + live issue comment posting (workflow card sits below stack trace inside ScrollView)
          const scrollDetail = async (y: number) => {
            expect((await app.sendAction({ action: 'scroll', target: 'issue-detail', y })).ok).toBe(true)
          }
          await scrollDetail(Number.MAX_SAFE_INTEGER)
          await app.waitForText('Investigating depth guard in serializer')
          await app.press('priority-critical')
          await app.waitForText('Priority set to critical')
          await app.fill('comment-input', 'Root cause confirmed via E2E')
          await app.press('comment-submit')
          await scrollDetail(Number.MAX_SAFE_INTEGER)
          await app.waitForText('Root cause confirmed via E2E')
          await scrollDetail(0)

          // 5. Test Snooze -> Snoozed tab -> Unsnooze lifecycle E2E
          await app.press('btn-snooze')
          await app.waitForText('Snoozed issue for 24 hours')
          await app.press('filter-snoozed')
          await app.waitForNode('issue-row-iss_range')
          await app.press('btn-unsnooze')
          await app.waitForText('Unsnoozed issue')
          await app.press('filter-unresolved')
          await app.waitForNode('issue-row-iss_range')

          // 6. Test Ignore -> Ignored tab -> Unignore AND Resolve -> Resolved -> Reopen lifecycle E2E
          await app.press('btn-ignore')
          await app.waitForText('Marked as ignored')
          await app.press('filter-ignored')
          await app.waitForNode('issue-row-iss_range')
          await app.press('btn-unignore')
          await app.waitForText('Marked as unresolved')
          await app.press('filter-unresolved')
          await app.waitForNode('issue-row-iss_range')

          await app.press('btn-resolve')
          await app.waitForText('Marked as resolved')
          await app.press('filter-resolved')
          await app.waitForNode('issue-row-iss_range')
          await app.press('btn-reopen')
          await app.waitForText('Marked as unresolved')
          await app.press('filter-unresolved')

          // 7. Test Sort: Velocity cycle + live search filter + Copy Digest (verifies real NSPasteboard write via craft.clipboard.write)
          await app.press('sort-toggle')
          await app.waitForText('Sort: Events')
          await app.press('sort-toggle')
          await app.waitForText('Sort: Velocity')
          await app.press('sort-toggle')
          await app.waitForText('Sort: Recent')

          // Structured Sentry search syntax works instantaneously in live search bar
          await app.fill('issues-search', 'level:fatal priority:critical')
          await app.waitForNode('issue-row-iss_range')
          await app.fill('issues-search', 'PostgresError')
          await app.waitForNode('issue-row-iss_sql')
          await app.fill('issues-search', '')
          const prevClipboard = Bun.spawnSync(['pbpaste']).stdout.toString()
          try {
            await app.press('copy-digest')
            await app.waitForText('Copied triage digest to clipboard.')
            const copied = Bun.spawnSync(['pbpaste']).stdout.toString()
            expect(copied).toContain('BugHQ Triage Digest')
            expect(copied).toContain('RangeError: Resource serialization exceeded the maximum depth')
          }
          finally {
            Bun.spawnSync(['pbcopy'], { stdin: new TextEncoder().encode(prevClipboard) })
          }

          // 8. Test appearance toggle + screenshot + Hotspots (Top Crashing Files + Velocity Leaders) + Quotas with ZERO JS errors
          await app.setAppearance('dark')
          await app.waitUntil(snapshot => snapshot.appearance === 'dark', 'macOS dark appearance')
          app.assertAppearance('dark')
          await app.waitUntil(() => app.node('workspace')?.style?.backgroundColor !== lightBackground, 'dark pane')
          expect(app.node('workspace')?.style?.backgroundColor).toContain('color(display-p3 0.107635 0.080503 0.08651')
          expect(app.node('workspace')?.style?.boxShadow?.[0]).toMatchObject({ spreadDistance: 0.75, blendMode: 'plusDarker' })
          expect(app.node('btn-resolve')?.style?.backgroundColor).toBe('color(display-p3 0.822678 0.392131 0.340375)')
          const shotPath = await app.screenshot(join(sandboxDir, 'bughq-issues-dark.png'))
          expect(statSync(shotPath).size).toBeGreaterThan(10_000)

          await app.press('nav-hotspots')
          await app.waitForNode('page-hotspots')
          await app.waitForText('Top Crashing Files')
          await app.waitForText('Velocity Leaders')
          await app.waitForText('Open Priority Breakdown')
          await app.press('topbar-editor-cycle')
          await app.waitForText('Code editor set to')

          // 9. Verify Observability section (APM P95, Web Vitals, N+1 SQL, live Uptime Ping, inline + Add Monitor, Replays, Feedback)
          await app.press('nav-observability')
          await app.waitForNode('page-observability')
          await app.waitForText('420ms')
          await app.waitForText('1850ms')
          await app.waitForText('N+1 SQL Queries Detected')
          await app.waitForText('Nightly Billing')
          await app.waitForText('Checkout button froze on Safari')
          await app.press('ping-uptime-um_1')
          await app.waitForText('Uptime check: UP (27ms)')
          await app.press('toggle-add-monitor')
          await app.fill('new-monitor-name', 'Checkout Worker')
          await app.fill('new-monitor-target', 'https://bughq.org/api/health')
          await app.press('new-monitor-save')
          await app.waitForText('Checkout Worker')

          // 10. Verify Quotas, Inbound Filter toggle, and Drop-In Sentry DSN / MCP / SDK setup card
          await app.press('nav-quotas')
          await app.waitForNode('page-quotas')
          await app.waitForText('Inbound Filters & PII Scrubbing')
          await app.waitForText('Drop-In SDK, Sentry DSN & MCP')
          await app.press('rule-localhost')
          await app.waitForText('Localhost filter enabled.')

          // Settings must open the requested pane, and changes must reach the live window.
          await app.setAppearance('light')
          await app.waitUntil(() => app.node('workspace')?.style?.backgroundColor === lightBackground, 'restored light pane')
          expect(app.node('workspace')?.style?.boxShadow).toEqual(lightShadows)
          await app.press('configure-sync')
          await app.waitForWindow('settings')
          await app.waitForText('Auto-refresh interval', { windowName: 'settings' })
          await app.press('settings-item-themes', 'settings')
          await app.waitForNode('light-theme', { windowName: 'settings' })
          expect(JSON.stringify(app.nodes('settings'))).not.toContain('questionmark.square.dashed')
          expect(app.node('light-theme', 'settings')?.value).toBe('ivory-gallery')
          expect(app.node('dark-theme', 'settings')?.value).toBe('oxblood-library')
          await app.pick('light-theme', 'alpine-milk', 'settings')
          await app.waitUntil(() => app.node('workspace')?.style?.backgroundColor !== lightBackground, 'new light theme')
          await app.pick('light-theme', 'ivory-gallery', 'settings')
          await app.waitUntil(() => app.node('workspace')?.style?.backgroundColor === lightBackground, 'original theme')
          await app.press('settings-item-workspaces', 'settings')
          await app.waitForText('Active Workspace', { windowName: 'settings' })
          const settingsSearch = app.nodes('settings').find(node => node.nativeClass === 'NSSearchField')
          expect(settingsSearch).toBeDefined()
          expect(app.visibleTexts('settings')).not.toContain('Light theme')
          await app.fill(settingsSearch!.id!, 'Light theme', 'settings')
          await app.waitForText('Light theme', { windowName: 'settings' })
          app.assertNoErrors()
          expect((await app.sendAction({ action: 'close', window: 'settings' })).ok).toBe(true)
          app.assertNoErrors().assertNoSessionError().assertPureNative()
        })
      }
      finally {
        rmSync(sandboxDir, { recursive: true, force: true })
        rmSync(dataDir, { recursive: true, force: true })
        rmSync(join(homedir(), 'Library/Logs', `${appName}.log`), { force: true })
      }
    })
  }, 60_000)
})
