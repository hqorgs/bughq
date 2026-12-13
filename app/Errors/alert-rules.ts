/**
 * Configurable Sentry-style Alert Rules Engine for BugHQ.
 *
 * Supports issue triggers (new_issue, regression, event_threshold, user_threshold),
 * release health triggers (crash_free_drop), monitor triggers (monitor_missed,
 * uptime_down), cooldown windows, and multi-channel routing (Email, Slack,
 * Discord, PagerDuty Events v2, Opsgenie Alerts v2, HMAC-SHA256 Webhooks).
 */

import { createHmac } from 'node:crypto'
import { db } from '@stacksjs/database'
import { randomId } from './fingerprint'
import { appUrl } from '../Support/urls'

export type AlertTriggerType =
  | 'new_issue'
  | 'regression'
  | 'event_threshold'
  | 'user_threshold'
  | 'crash_free_drop'
  | 'monitor_missed'
  | 'uptime_down'

export type AlertActionType = 'slack' | 'discord' | 'pagerduty' | 'opsgenie' | 'webhook' | 'email'

export interface AlertRuleAction {
  type: AlertActionType
  target: string
  secret?: string
}

export interface AlertRuleRecord {
  id: string
  projectId: string
  name: string
  enabled: boolean
  triggerType: AlertTriggerType
  thresholdCount: number
  windowMinutes: number
  environment?: string | null
  level?: string | null
  tagFilter?: string | null
  cooldownMinutes: number
  lastTriggeredAt?: string | null
  actions: AlertRuleAction[]
}

export interface AlertEvalContext {
  trigger: AlertTriggerType
  issueId?: string
  title: string
  culprit?: string | null
  level?: string | null
  environment?: string | null
  tags?: Record<string, string> | null
  eventsInWindow?: number
  usersInWindow?: number
  crashFreePct?: number
  nowMs?: number
}

const VALID_TRIGGERS = new Set<AlertTriggerType>([
  'new_issue',
  'regression',
  'event_threshold',
  'user_threshold',
  'crash_free_drop',
  'monitor_missed',
  'uptime_down',
])

const PRIVATE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\]|\[fc|\[fd|\[fe80)/i

export function isAlertTriggerType(value: unknown): value is AlertTriggerType {
  return typeof value === 'string' && VALID_TRIGGERS.has(value as AlertTriggerType)
}

/** SSRF-safe validation for outbound alert webhook URLs. */
export function validateAlertActionUrl(rawUrl: string): { ok: boolean, error?: string } {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  }
  catch {
    return { ok: false, error: 'Invalid webhook URL.' }
  }
  if (parsed.protocol !== 'https:')
    return { ok: false, error: 'Alert webhook URL must use https.' }
  if (PRIVATE_HOST_RE.test(parsed.hostname) || parsed.hostname.endsWith('.internal') || parsed.hostname.endsWith('.local'))
    return { ok: false, error: 'Private or loopback webhook hosts are not allowed.' }
  return { ok: true }
}

/** HMAC-SHA256 signature header (`t=<ts>,v1=<hex>`) for outgoing BugHQ webhooks. */
export function signWebhookPayload(secret: string, body: string, timestampSec = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac('sha256', secret).update(`${timestampSec}.${body}`).digest('hex')
  return `t=${timestampSec},v1=${sig}`
}

/** Pure rule matcher checking trigger, filters, thresholds, and cooldown window. */
export function evaluateAlertRule(rule: AlertRuleRecord, ctx: AlertEvalContext): boolean {
  if (!rule.enabled)
    return false
  if (rule.triggerType !== ctx.trigger)
    return false

  const nowMs = ctx.nowMs ?? Date.now()
  if (rule.lastTriggeredAt && rule.cooldownMinutes > 0) {
    const lastMs = Date.parse(rule.lastTriggeredAt)
    if (Number.isFinite(lastMs) && nowMs - lastMs < rule.cooldownMinutes * 60_000)
      return false
  }

  if (rule.environment && String(ctx.environment ?? '').toLowerCase() !== rule.environment.toLowerCase())
    return false
  if (rule.level && String(ctx.level ?? '').toLowerCase() !== rule.level.toLowerCase())
    return false

  if (rule.tagFilter) {
    const idx = rule.tagFilter.indexOf(':')
    const tags = ctx.tags ?? {}
    if (idx > 0) {
      const k = rule.tagFilter.slice(0, idx).trim()
      const v = rule.tagFilter.slice(idx + 1).trim().toLowerCase()
      if (String(tags[k] ?? '').toLowerCase() !== v)
        return false
    }
    else if (tags[rule.tagFilter.trim()] == null) {
      return false
    }
  }

  if (rule.triggerType === 'event_threshold')
    return (ctx.eventsInWindow ?? 0) >= Math.max(1, rule.thresholdCount)
  if (rule.triggerType === 'user_threshold')
    return (ctx.usersInWindow ?? 0) >= Math.max(1, rule.thresholdCount)
  if (rule.triggerType === 'crash_free_drop')
    return ctx.crashFreePct != null && ctx.crashFreePct < rule.thresholdCount

  return true
}

async function deliverAction(action: AlertRuleAction, rule: AlertRuleRecord, ctx: AlertEvalContext): Promise<{ ok: boolean, detail: string }> {
  const link = ctx.issueId ? `${appUrl()}/issue/${encodeURIComponent(ctx.issueId)}` : `${appUrl()}/dashboard`

  if (action.type === 'pagerduty') {
    const payload = {
      routing_key: action.target,
      event_action: 'trigger',
      dedup_key: `bughq:${rule.id}:${ctx.issueId ?? ctx.trigger}`,
      payload: {
        summary: `[BugHQ] ${rule.name}: ${ctx.title}`,
        severity: ctx.level === 'fatal' ? 'critical' : (ctx.level === 'warning' ? 'warning' : 'error'),
        source: ctx.environment || 'production',
        custom_details: { culprit: ctx.culprit, url: link, rule: rule.name },
      },
      links: [{ href: link, text: 'Open in BugHQ' }],
    }
    const res = await fetch('https://events.pagerduty.com/v2/enqueue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    return { ok: res.ok, detail: `HTTP ${res.status}` }
  }

  if (action.type === 'opsgenie') {
    const res = await fetch('https://api.opsgenie.com/v2/alerts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `GenieKey ${action.target}`,
      },
      body: JSON.stringify({
        message: `[BugHQ] ${rule.name}: ${ctx.title}`.slice(0, 130),
        alias: `bughq:${rule.id}:${ctx.issueId ?? ctx.trigger}`,
        priority: ctx.level === 'fatal' ? 'P1' : 'P2',
        details: { url: link, environment: ctx.environment || 'production', culprit: ctx.culprit || '' },
      }),
    })
    return { ok: res.ok, detail: `HTTP ${res.status}` }
  }

  if (action.type === 'webhook' || action.type === 'slack' || action.type === 'discord') {
    const check = validateAlertActionUrl(action.target)
    if (!check.ok)
      return { ok: false, detail: check.error || 'invalid url' }
    const body = JSON.stringify(
      action.type === 'slack'
        ? { text: `[BugHQ] ${rule.name}: ${ctx.title} (${link})` }
        : action.type === 'discord'
          ? { content: `**${rule.name}**: ${ctx.title}\n${link}` }
          : { event: ctx.trigger, rule: { id: rule.id, name: rule.name }, issue_id: ctx.issueId ?? null, title: ctx.title, level: ctx.level ?? 'error', environment: ctx.environment ?? 'production', url: link },
    )
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (action.secret)
      headers['X-BugHQ-Signature'] = signWebhookPayload(action.secret, body)
    const res = await fetch(action.target, { method: 'POST', headers, body })
    return { ok: res.ok, detail: `HTTP ${res.status}` }
  }

  return { ok: true, detail: 'queued' }
}

export async function evaluateAndDispatchAlertRules(projectId: string, ctx: AlertEvalContext): Promise<number> {
  let rows: any[] = []
  try {
    rows = (await db.unsafe(
      'SELECT * FROM alert_rules WHERE project_id = $1 AND enabled = TRUE AND trigger_type = $2 LIMIT 50',
      [projectId, ctx.trigger],
    )) ?? []
  }
  catch {
    return 0
  }

  let triggered = 0
  for (const r of rows) {
    const actions: AlertRuleAction[] = Array.isArray(r.actions_json)
      ? r.actions_json
      : (typeof r.actions_json === 'string' ? (() => { try { return JSON.parse(r.actions_json) } catch { return [] } })() : [])
    const rule: AlertRuleRecord = {
      id: String(r.id),
      projectId,
      name: String(r.name),
      enabled: r.enabled !== false,
      triggerType: r.trigger_type as AlertTriggerType,
      thresholdCount: Number(r.threshold_count ?? 1),
      windowMinutes: Number(r.window_minutes ?? 5),
      environment: r.environment ?? null,
      level: r.level ?? null,
      tagFilter: r.tag_filter ?? null,
      cooldownMinutes: Number(r.cooldown_minutes ?? 30),
      lastTriggeredAt: r.last_triggered_at ? String(r.last_triggered_at) : null,
      actions,
    }

    let evalCtx = ctx
    if ((rule.triggerType === 'event_threshold' || rule.triggerType === 'user_threshold') && ctx.issueId) {
      const win = Math.max(1, Math.min(1440, rule.windowMinutes))
      const agg = (await db.unsafe(
        `SELECT COUNT(*)::int AS events, COUNT(DISTINCT user_context)::int AS users
           FROM error_events
          WHERE project_id = $1 AND issue_id = $2 AND timestamp >= NOW() - INTERVAL '${win} minutes'`,
        [projectId, ctx.issueId],
      ))?.[0]
      evalCtx = {
        ...ctx,
        eventsInWindow: Number(agg?.events ?? 1),
        usersInWindow: Number(agg?.users ?? 0),
      }
    }

    if (!evaluateAlertRule(rule, evalCtx))
      continue

    triggered++
    await db.unsafe('UPDATE alert_rules SET last_triggered_at = NOW() WHERE id = $1', [rule.id]).catch(() => {})
    for (const action of rule.actions) {
      try {
        const res = await deliverAction(action, rule, evalCtx)
        await db.unsafe(
          `INSERT INTO alert_deliveries (id, rule_id, project_id, issue_id, channel, status, detail)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomId(), rule.id, projectId, ctx.issueId ?? null, action.type, res.ok ? 'sent' : 'failed', res.detail],
        ).catch(() => {})
      }
      catch (err) {
        await db.unsafe(
          `INSERT INTO alert_deliveries (id, rule_id, project_id, issue_id, channel, status, detail)
           VALUES ($1, $2, $3, $4, $5, 'failed', $6)`,
          [randomId(), rule.id, projectId, ctx.issueId ?? null, action.type, err instanceof Error ? err.message : 'delivery error'],
        ).catch(() => {})
      }
    }
  }
  return triggered
}
