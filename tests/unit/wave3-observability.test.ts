import { describe, expect, it } from 'bun:test'
import {
  buildFlamegraphTree,
  computePerformanceSummary,
  detectNPlusOneSpans,
  normalizeTransaction,
} from '../../app/Performance/tracing'
import {
  computeNextCronRun,
  evaluateCronMonitorState,
  runUptimeProbe,
} from '../../app/Monitors/monitors'

describe('Wave 3: APM tracing, Web Vitals, N+1 SQL detection, profiling flamegraphs, Cron & Uptime monitors', () => {
  it('normalizes Sentry/BugHQ transactions, computes P50/P75/P95/P99 + Apdex + Web Vitals, and detects N+1 queries', () => {
    const tx = normalizeTransaction({
      transaction: 'GET /api/orders',
      start_timestamp: 1734100000.0,
      timestamp: 1734100000.42,
      contexts: { trace: { trace_id: 'tr_abc123', span_id: 'sp_root', op: 'http.server', status: 'ok' } },
      measurements: { lcp: { value: 1850 }, inp: { value: 110 }, cls: { value: 0.04 }, ttfb: { value: 120 } },
      spans: [
        { op: 'db.sql.query', description: 'SELECT * FROM items WHERE order_id = 1', start_offset_ms: 10, duration_ms: 12 },
        { op: 'db.sql.query', description: 'SELECT * FROM items WHERE order_id = 2', start_offset_ms: 25, duration_ms: 14 },
        { op: 'db.sql.query', description: 'SELECT * FROM items WHERE order_id = 3', start_offset_ms: 40, duration_ms: 11 },
        { op: 'db.sql.query', description: 'SELECT * FROM items WHERE order_id = 4', start_offset_ms: 55, duration_ms: 13 },
        { op: 'db.sql.query', description: 'SELECT * FROM items WHERE order_id = 5', start_offset_ms: 70, duration_ms: 15 },
      ],
    })
    expect(tx).not.toBeNull()
    expect(tx?.traceId).toBe('tr_abc123')
    expect(tx?.durationMs).toBe(420)
    expect(tx?.lcpMs).toBe(1850)

    const nPlusOne = detectNPlusOneSpans(tx!.spans)
    expect(nPlusOne).toHaveLength(1)
    expect(nPlusOne[0]?.query).toBe('SELECT * FROM items WHERE order_id = ?')
    expect(nPlusOne[0]?.count).toBe(5)
    expect(nPlusOne[0]?.totalDurationMs).toBe(65)

    const summary = computePerformanceSummary([
      { durationMs: 120, status: 'ok', lcpMs: 1200, inpMs: 80, cls: 0.02, ttfbMs: 90 },
      { durationMs: 250, status: 'ok', lcpMs: 1800, inpMs: 120, cls: 0.05, ttfbMs: 140 },
      { durationMs: 600, status: 'ok', lcpMs: 2400, inpMs: 200, cls: 0.12, ttfbMs: 220 },
      { durationMs: 1800, status: 'internal_error', lcpMs: 3900, inpMs: 350, cls: 0.25, ttfbMs: 500 },
    ], 300)
    expect(summary.count).toBe(4)
    expect(summary.p50Ms).toBe(250)
    expect(summary.p95Ms).toBe(1800)
    expect(summary.errorRatePct).toBe(25)
    expect(summary.apdex).toBe(0.625)
    expect(summary.webVitals.lcpP75).toBe(2400)
  })

  it('builds hierarchical flamegraph trees from sampled stacks', () => {
    const tree = buildFlamegraphTree([
      ['main', 'handleRequest', 'parseJson'],
      ['main', 'handleRequest', 'parseJson'],
      ['main', 'handleRequest', 'renderHtml'],
    ])
    expect(tree.totalSamples).toBe(3)
    expect(tree.children[0]?.name).toBe('main')
    const handler = tree.children[0]?.children[0]
    expect(handler?.children[0]?.name).toBe('parseJson')
    expect(handler?.children[0]?.selfSamples).toBe(2)
    expect(handler?.children[0]?.pct).toBe(66.7)
  })

  it('parses cron schedules via @stacksjs/cron, detects missed/timed-out monitors, and runs SSRF-safe uptime probes', async () => {
    const base = new Date('2026-12-13T12:00:00.000Z')
    const next = computeNextCronRun('*/15 * * * *', 'UTC', base)
    expect(next?.toISOString()).toBe('2026-12-13T12:15:00.000Z')
    expect(computeNextCronRun('not a cron')).toBeNull()

    expect(evaluateCronMonitorState({
      status: 'ok',
      nextExpectedAt: '2026-12-13T12:00:00.000Z',
      checkinMarginMin: 5,
    }, Date.parse('2026-12-13T12:10:00.000Z'))).toBe('missed')

    expect(evaluateCronMonitorState({
      status: 'in_progress',
      lastCheckinAt: '2026-12-13T11:00:00.000Z',
      maxRuntimeMin: 30,
    }, Date.parse('2026-12-13T12:00:00.000Z'))).toBe('timed_out')

    // Uptime SSRF guard blocks loopback
    const blocked = await runUptimeProbe({ id: 'u1', projectId: 'p1', name: 'Local', url: 'https://127.0.0.1/health' })
    expect(blocked.ok).toBe(false)

    // Uptime probe verifies status code + body assertion
    const okProbe = await runUptimeProbe(
      { id: 'u2', projectId: 'p1', name: 'API', url: 'https://bughq.org/health', expectedStatus: 200, expectedBody: '"ok":true' },
      (async () => new Response('{"ok":true}', { status: 200 })) as typeof fetch,
    )
    expect(okProbe.ok).toBe(true)
    expect(okProbe.statusCode).toBe(200)
  })
})
