/**
 * Performance Monitoring (APM), Distributed Tracing, Web Vitals, N+1 SQL
 * Query Detection, and Continuous Profiling Flamegraphs for BugHQ.
 */

import { db } from '@stacksjs/database'
import { randomId } from '../Errors/fingerprint'

export interface NormalizedSpan {
  spanId: string
  parentSpanId: string | null
  op: string
  description: string
  status: string
  startOffsetMs: number
  durationMs: number
  data?: Record<string, unknown> | null
}

export interface NormalizedTransaction {
  traceId: string
  spanId: string
  parentSpanId: string | null
  name: string
  op: string
  status: string
  durationMs: number
  environment: string
  release: string | null
  url: string | null
  httpMethod: string | null
  httpStatus: number | null
  userId: string | null
  lcpMs: number | null
  inpMs: number | null
  cls: number | null
  fcpMs: number | null
  ttfbMs: number | null
  tags: Record<string, string> | null
  measurements: Record<string, number> | null
  timestamp: string
  spans: NormalizedSpan[]
}

function toMs(raw: unknown): number | null {
  if (raw == null)
    return null
  const num = typeof raw === 'object' && 'value' in (raw as any) ? Number((raw as any).value) : Number(raw)
  return Number.isFinite(num) ? num : null
}

function epochToMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw))
    return raw > 1e12 ? raw : raw * 1000
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw)
    if (Number.isFinite(num))
      return num > 1e12 ? num : num * 1000
    const parsed = Date.parse(raw)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** Parse either a BugHQ `/api/traces` payload or a Sentry Envelope `transaction` item. */
export function normalizeTransaction(raw: Record<string, any>): NormalizedTransaction | null {
  if (!raw || typeof raw !== 'object')
    return null
  const traceCtx = raw.contexts?.trace && typeof raw.contexts.trace === 'object' ? raw.contexts.trace : {}
  const name = String(raw.transaction ?? raw.name ?? '').trim().slice(0, 255)
  if (!name)
    return null

  const startMs = epochToMs(raw.start_timestamp ?? raw.startTimestamp) ?? Date.now()
  const endMs = epochToMs(raw.timestamp ?? raw.endTimestamp)
  const durationMs = toMs(raw.duration_ms ?? raw.durationMs)
    ?? (endMs != null ? Math.max(0, endMs - startMs) : 0)

  const traceId = String(raw.trace_id ?? raw.traceId ?? traceCtx.trace_id ?? randomId()).trim().slice(0, 64)
  const spanId = String(raw.span_id ?? raw.spanId ?? traceCtx.span_id ?? randomId().slice(0, 16)).trim().slice(0, 64)
  const parentSpanId = (raw.parent_span_id ?? raw.parentSpanId ?? traceCtx.parent_span_id ?? null)
    ? String(raw.parent_span_id ?? raw.parentSpanId ?? traceCtx.parent_span_id).trim().slice(0, 64)
    : null

  const measRaw = raw.measurements && typeof raw.measurements === 'object' ? raw.measurements as Record<string, any> : {}
  const measurements: Record<string, number> = {}
  for (const [k, v] of Object.entries(measRaw)) {
    const val = toMs(v)
    if (val != null)
      measurements[k] = val
  }

  const lcpMs = toMs(raw.lcp_ms ?? raw.lcpMs ?? measurements.lcp)
  const inpMs = toMs(raw.inp_ms ?? raw.inpMs ?? measurements.inp)
  const cls = toMs(raw.cls ?? measurements.cls)
  const fcpMs = toMs(raw.fcp_ms ?? raw.fcpMs ?? measurements.fcp)
  const ttfbMs = toMs(raw.ttfb_ms ?? raw.ttfbMs ?? measurements.ttfb)

  const rawSpans = Array.isArray(raw.spans) ? raw.spans : []
  const spans: NormalizedSpan[] = []
  for (const s of rawSpans.slice(0, 200)) {
    if (!s || typeof s !== 'object')
      continue
    const sStart = epochToMs(s.start_timestamp ?? s.startTimestamp)
    const sEnd = epochToMs(s.timestamp ?? s.endTimestamp)
    const sOffset = toMs(s.start_offset_ms ?? s.startOffsetMs) ?? (sStart != null ? Math.max(0, sStart - startMs) : 0)
    const sDur = toMs(s.duration_ms ?? s.durationMs) ?? (sStart != null && sEnd != null ? Math.max(0, sEnd - sStart) : 0)
    spans.push({
      spanId: String(s.span_id ?? s.spanId ?? randomId().slice(0, 16)).slice(0, 64),
      parentSpanId: s.parent_span_id ?? s.parentSpanId ? String(s.parent_span_id ?? s.parentSpanId).slice(0, 64) : spanId,
      op: String(s.op ?? 'function').trim().slice(0, 64) || 'function',
      description: String(s.description ?? s.name ?? '').trim().slice(0, 1000),
      status: String(s.status ?? 'ok').trim().slice(0, 32) || 'ok',
      startOffsetMs: sOffset,
      durationMs: sDur,
      data: s.data && typeof s.data === 'object' ? s.data : null,
    })
  }

  return {
    traceId,
    spanId,
    parentSpanId,
    name,
    op: String(raw.op ?? traceCtx.op ?? 'http.server').trim().slice(0, 64) || 'http.server',
    status: String(raw.status ?? traceCtx.status ?? 'ok').trim().slice(0, 32) || 'ok',
    durationMs: Math.max(0, Math.round(durationMs * 100) / 100),
    environment: String(raw.environment ?? 'production').trim().slice(0, 64) || 'production',
    release: raw.release ? String(raw.release).trim().slice(0, 128) : null,
    url: raw.url ?? raw.request?.url ? String(raw.url ?? raw.request?.url).slice(0, 1000) : null,
    httpMethod: raw.http_method ?? raw.request?.method ? String(raw.http_method ?? raw.request?.method).toUpperCase().slice(0, 16) : null,
    httpStatus: raw.http_status != null ? (Number(raw.http_status) || null) : (raw.contexts?.response?.status_code ? Number(raw.contexts.response.status_code) : null),
    userId: raw.user?.id != null ? String(raw.user.id).slice(0, 128) : null,
    lcpMs,
    inpMs,
    cls,
    fcpMs,
    ttfbMs,
    tags: raw.tags && typeof raw.tags === 'object' && !Array.isArray(raw.tags) ? raw.tags : null,
    measurements: Object.keys(measurements).length > 0 ? measurements : null,
    timestamp: new Date(endMs ?? startMs).toISOString(),
    spans,
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0)
    return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round((sorted[idx] ?? 0) * 100) / 100
}

export interface PerformanceSummary {
  count: number
  p50Ms: number
  p75Ms: number
  p95Ms: number
  p99Ms: number
  avgMs: number
  apdex: number
  errorRatePct: number
  webVitals: {
    lcpP75: number | null
    inpP75: number | null
    clsP75: number | null
    ttfbP75: number | null
  }
}

/** Compute P50/P75/P95/P99 latency, Apdex score, error rate, and Web Vitals P75. */
export function computePerformanceSummary(
  transactions: Array<{
    durationMs?: number
    duration_ms?: number
    status?: string
    lcpMs?: number | null
    lcp_ms?: number | null
    inpMs?: number | null
    inp_ms?: number | null
    cls?: number | null
    ttfbMs?: number | null
    ttfb_ms?: number | null
  }>,
  apdexThresholdMs = 300,
): PerformanceSummary {
  const count = transactions.length
  if (count === 0) {
    return {
      count: 0,
      p50Ms: 0,
      p75Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      avgMs: 0,
      apdex: 1,
      errorRatePct: 0,
      webVitals: { lcpP75: null, inpP75: null, clsP75: null, ttfbP75: null },
    }
  }

  const durations = transactions.map(t => Math.max(0, Number(t.durationMs ?? t.duration_ms ?? 0))).sort((a, b) => a - b)
  const sum = durations.reduce((a, b) => a + b, 0)
  let satisfied = 0
  let tolerating = 0
  let errored = 0
  const lcps: number[] = []
  const inps: number[] = []
  const clss: number[] = []
  const ttfbs: number[] = []

  for (const t of transactions) {
    const d = Math.max(0, Number(t.durationMs ?? t.duration_ms ?? 0))
    const status = String(t.status ?? 'ok').toLowerCase()
    const isErr = status !== 'ok' && status !== '200' && status !== '201' && status !== '204'
    if (isErr) {
      errored++
    }
    else if (d <= apdexThresholdMs) {
      satisfied++
    }
    else if (d <= apdexThresholdMs * 4) {
      tolerating++
    }
    const lcp = t.lcpMs ?? t.lcp_ms
    if (lcp != null && Number.isFinite(Number(lcp)))
      lcps.push(Number(lcp))
    const inp = t.inpMs ?? t.inp_ms
    if (inp != null && Number.isFinite(Number(inp)))
      inps.push(Number(inp))
    if (t.cls != null && Number.isFinite(Number(t.cls)))
      clss.push(Number(t.cls))
    const ttfb = t.ttfbMs ?? t.ttfb_ms
    if (ttfb != null && Number.isFinite(Number(ttfb)))
      ttfbs.push(Number(ttfb))
  }

  lcps.sort((a, b) => a - b)
  inps.sort((a, b) => a - b)
  clss.sort((a, b) => a - b)
  ttfbs.sort((a, b) => a - b)

  return {
    count,
    p50Ms: percentile(durations, 50),
    p75Ms: percentile(durations, 75),
    p95Ms: percentile(durations, 95),
    p99Ms: percentile(durations, 99),
    avgMs: Math.round((sum / count) * 100) / 100,
    apdex: Math.round(((satisfied + tolerating * 0.5) / count) * 1000) / 1000,
    errorRatePct: Math.round((errored / count) * 1000) / 10,
    webVitals: {
      lcpP75: lcps.length ? percentile(lcps, 75) : null,
      inpP75: inps.length ? percentile(inps, 75) : null,
      clsP75: clss.length ? percentile(clss, 75) : null,
      ttfbP75: ttfbs.length ? percentile(ttfbs, 75) : null,
    },
  }
}

export function normalizeSqlPattern(sql: string): string {
  return String(sql || '')
    .replace(/'[^']*'/g, '?')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '?')
    .replace(/\b\d+(?:\.\d+)?\b/g, '?')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface NPlusOneFinding {
  query: string
  count: number
  totalDurationMs: number
  avgDurationMs: number
}

/** Detect N+1 SQL query performance issues inside a transaction's spans. */
export function detectNPlusOneSpans(
  spans: Array<{ op?: string, description?: string, durationMs?: number, duration_ms?: number }>,
  minCount = 5,
): NPlusOneFinding[] {
  const groups = new Map<string, { count: number, totalMs: number }>()
  for (const s of spans) {
    const op = String(s.op ?? '').toLowerCase()
    if (!op.startsWith('db'))
      continue
    const pattern = normalizeSqlPattern(String(s.description ?? ''))
    if (!pattern)
      continue
    const entry = groups.get(pattern) ?? { count: 0, totalMs: 0 }
    entry.count++
    entry.totalMs += Math.max(0, Number(s.durationMs ?? s.duration_ms ?? 0))
    groups.set(pattern, entry)
  }
  return [...groups.entries()]
    .filter(([, g]) => g.count >= minCount)
    .map(([query, g]) => ({
      query,
      count: g.count,
      totalDurationMs: Math.round(g.totalMs * 100) / 100,
      avgDurationMs: Math.round((g.totalMs / g.count) * 100) / 100,
    }))
    .sort((a, b) => b.totalDurationMs - a.totalDurationMs)
}

export interface FlamegraphNode {
  name: string
  selfSamples: number
  totalSamples: number
  pct: number
  children: FlamegraphNode[]
}

/** Collapse sampled stack frames (root-to-leaf arrays) into a hierarchical flamegraph tree. */
export function buildFlamegraphTree(samples: string[][]): FlamegraphNode {
  const root: FlamegraphNode = { name: '(root)', selfSamples: 0, totalSamples: 0, pct: 100, children: [] }
  for (const stack of samples) {
    root.totalSamples++
    let node = root
    for (let i = 0; i < stack.length; i++) {
      const fn = String(stack[i] || '<anonymous>').trim() || '<anonymous>'
      let child = node.children.find(c => c.name === fn)
      if (!child) {
        child = { name: fn, selfSamples: 0, totalSamples: 0, pct: 0, children: [] }
        node.children.push(child)
      }
      child.totalSamples++
      if (i === stack.length - 1)
        child.selfSamples++
      node = child
    }
  }
  const total = Math.max(1, root.totalSamples)
  const assignPct = (n: FlamegraphNode): void => {
    n.pct = Math.round((n.totalSamples / total) * 1000) / 10
    n.children.sort((a, b) => b.totalSamples - a.totalSamples)
    for (const c of n.children)
      assignPct(c)
  }
  assignPct(root)
  return root
}

export async function recordTransaction(projectId: string, tx: NormalizedTransaction): Promise<string> {
  const id = randomId()
  await db.unsafe(
    `INSERT INTO perf_transactions (
       id, project_id, trace_id, span_id, parent_span_id, name, op, status,
       duration_ms, environment, release, url, http_method, http_status, user_id,
       lcp_ms, inp_ms, cls, fcp_ms, ttfb_ms, tags_json, measurements_json, timestamp
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
    [
      id,
      projectId,
      tx.traceId,
      tx.spanId,
      tx.parentSpanId,
      tx.name,
      tx.op,
      tx.status,
      tx.durationMs,
      tx.environment,
      tx.release,
      tx.url,
      tx.httpMethod,
      tx.httpStatus,
      tx.userId,
      tx.lcpMs,
      tx.inpMs,
      tx.cls,
      tx.fcpMs,
      tx.ttfbMs,
      tx.tags ? JSON.stringify(tx.tags) : null,
      tx.measurements ? JSON.stringify(tx.measurements) : null,
      tx.timestamp,
    ],
  )
  for (const s of tx.spans) {
    await db.unsafe(
      `INSERT INTO perf_spans (id, transaction_id, project_id, trace_id, span_id, parent_span_id, op, description, status, start_offset_ms, duration_ms, data_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [randomId(), id, projectId, tx.traceId, s.spanId, s.parentSpanId, s.op, s.description, s.status, s.startOffsetMs, s.durationMs, s.data ? JSON.stringify(s.data) : null],
    )
  }
  return id
}
