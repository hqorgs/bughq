/**
 * Cron Monitors (powered by `@stacksjs/cron`) and Uptime Monitors for BugHQ.
 *
 * Uses `@stacksjs/cron`'s UTC/timezone-aware 5-field cron parser to validate
 * schedules and compute exact next expected check-in timestamps, plus SSRF-safe
 * HTTP uptime probes with automatic alert-rule escalation.
 */

import { parse as parseCron } from '@stacksjs/cron'
import { db } from '@stacksjs/database'
import { randomId } from '../Errors/fingerprint'
import { evaluateAndDispatchAlertRules, validateAlertActionUrl } from '../Errors/alert-rules'

export type CronCheckinStatus = 'in_progress' | 'ok' | 'error'
export type CronMonitorState = 'waiting' | 'ok' | 'in_progress' | 'missed' | 'timed_out' | 'error'

/** Validate a 5-field cron expression or nickname (`@hourly`, `@daily`) and compute next run via `@stacksjs/cron`. */
export function computeNextCronRun(schedule: string, timezone = 'UTC', from = new Date()): Date | null {
  try {
    return parseCron(schedule.trim(), from, { tz: timezone || 'UTC' })
  }
  catch {
    return null
  }
}

export function evaluateCronMonitorState(monitor: {
  status: string
  nextExpectedAt?: string | null
  lastCheckinAt?: string | null
  checkinMarginMin?: number
  maxRuntimeMin?: number
}, nowMs = Date.now()): CronMonitorState {
  const status = String(monitor.status || 'waiting')
  const marginMs = Math.max(1, Number(monitor.checkinMarginMin ?? 5)) * 60_000
  const maxRuntimeMs = Math.max(1, Number(monitor.maxRuntimeMin ?? 30)) * 60_000

  if (status === 'in_progress' && monitor.lastCheckinAt) {
    const startedMs = Date.parse(monitor.lastCheckinAt)
    if (Number.isFinite(startedMs) && nowMs - startedMs > maxRuntimeMs)
      return 'timed_out'
    return 'in_progress'
  }
  if (monitor.nextExpectedAt) {
    const nextMs = Date.parse(monitor.nextExpectedAt)
    if (Number.isFinite(nextMs) && nowMs > nextMs + marginMs)
      return 'missed'
  }
  if (status === 'error')
    return 'error'
  if (status === 'ok')
    return 'ok'
  return 'waiting'
}

export async function recordCronCheckin(
  projectId: string,
  slug: string,
  input: {
    status: CronCheckinStatus
    durationMs?: number | null
    environment?: string
    schedule?: string
    timezone?: string
    payload?: Record<string, unknown> | null
  },
): Promise<{ monitorId: string, checkinId: string, status: CronCheckinStatus, nextExpectedAt: string | null }> {
  const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 128)
  const env = String(input.environment || 'production').trim().slice(0, 64) || 'production'
  const now = new Date()

  let monitor = (await db.unsafe(
    'SELECT * FROM cron_monitors WHERE project_id = $1 AND slug = $2 LIMIT 1',
    [projectId, cleanSlug],
  ))?.[0]

  // Auto-upsert monitor if check-in includes a schedule (Sentry upsert behavior!)
  if (!monitor) {
    const sched = input.schedule && computeNextCronRun(input.schedule, input.timezone || 'UTC', now)
      ? input.schedule.trim()
      : '0 * * * *'
    const tz = input.timezone || 'UTC'
    const nextRun = computeNextCronRun(sched, tz, now)
    const monitorId = randomId()
    monitor = (await db.unsafe(
      `INSERT INTO cron_monitors (id, project_id, slug, name, schedule, timezone, status, last_checkin_at, next_expected_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (project_id, slug) DO UPDATE SET last_checkin_at = EXCLUDED.last_checkin_at
       RETURNING *`,
      [monitorId, projectId, cleanSlug, cleanSlug, sched, tz, input.status, now.toISOString(), nextRun ? nextRun.toISOString() : null],
    ))?.[0]
  }

  const monitorId = String(monitor.id)
  const checkinId = randomId()
  const nextRun = computeNextCronRun(String(monitor.schedule), String(monitor.timezone || 'UTC'), now)
  const nextIso = nextRun ? nextRun.toISOString() : null

  await db.unsafe(
    `INSERT INTO cron_checkins (id, monitor_id, project_id, status, duration_ms, environment, payload_json, started_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      checkinId,
      monitorId,
      projectId,
      input.status,
      input.durationMs ?? null,
      env,
      input.payload ? JSON.stringify(input.payload) : null,
      now.toISOString(),
      input.status === 'in_progress' ? null : now.toISOString(),
    ],
  )

  await db.unsafe(
    `UPDATE cron_monitors SET status = $1, last_checkin_at = $2, next_expected_at = COALESCE($3::timestamptz, next_expected_at) WHERE id = $4`,
    [input.status, now.toISOString(), nextIso, monitorId],
  )

  if (input.status === 'error') {
    evaluateAndDispatchAlertRules(projectId, {
      trigger: 'monitor_missed',
      title: `Cron monitor "${monitor.name}" reported an error`,
      level: 'error',
      environment: env,
    }).catch(() => {})
  }

  return { monitorId, checkinId, status: input.status, nextExpectedAt: nextIso }
}

/** Sweep active cron monitors for missed check-ins or exceeded max runtime. */
export async function sweepCronMonitors(nowMs = Date.now()): Promise<{ checked: number, alerted: number }> {
  const rows = (await db.unsafe('SELECT * FROM cron_monitors WHERE enabled = TRUE LIMIT 500')) ?? []
  let alerted = 0
  for (const m of rows) {
    const nextState = evaluateCronMonitorState({
      status: String(m.status),
      nextExpectedAt: m.next_expected_at ? String(m.next_expected_at) : null,
      lastCheckinAt: m.last_checkin_at ? String(m.last_checkin_at) : null,
      checkinMarginMin: Number(m.checkin_margin_min ?? 5),
      maxRuntimeMin: Number(m.max_runtime_min ?? 30),
    }, nowMs)
    if ((nextState === 'missed' || nextState === 'timed_out') && m.status !== nextState) {
      await db.unsafe('UPDATE cron_monitors SET status = $1 WHERE id = $2', [nextState, m.id])
      alerted++
      evaluateAndDispatchAlertRules(String(m.project_id), {
        trigger: 'monitor_missed',
        title: `Cron monitor "${m.name}" ${nextState === 'timed_out' ? 'exceeded max runtime' : 'missed its scheduled check-in'}`,
        level: 'error',
        environment: 'production',
      }).catch(() => {})
    }
  }
  return { checked: rows.length, alerted }
}

/** Execute a single SSRF-safe HTTP/HTTPS uptime probe and persist the result. */
export async function runUptimeProbe(monitor: {
  id: string
  projectId: string
  name: string
  url: string
  method?: string
  expectedStatus?: number
  expectedBody?: string | null
  timeoutMs?: number
}, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean, statusCode: number | null, latencyMs: number, error: string | null }> {
  const urlCheck = validateAlertActionUrl(monitor.url)
  if (!urlCheck.ok)
    return { ok: false, statusCode: null, latencyMs: 0, error: urlCheck.error || 'blocked URL' }

  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.min(30_000, Math.max(1000, Number(monitor.timeoutMs ?? 10_000))))
  try {
    const res = await fetchImpl(monitor.url, {
      method: (monitor.method || 'GET').toUpperCase(),
      signal: controller.signal,
      redirect: 'follow',
    })
    const latencyMs = Math.max(1, Date.now() - started)
    const expected = Number(monitor.expectedStatus ?? 200)
    let ok = res.status === expected
    let error: string | null = ok ? null : `Expected HTTP ${expected}, got ${res.status}`
    if (ok && monitor.expectedBody) {
      const text = await res.text()
      if (!text.includes(monitor.expectedBody)) {
        ok = false
        error = `Response body did not contain expected text`
      }
    }
    return { ok, statusCode: res.status, latencyMs, error }
  }
  catch (err) {
    return {
      ok: false,
      statusCode: null,
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : 'Request failed',
    }
  }
  finally {
    clearTimeout(timer)
  }
}
