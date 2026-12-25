/**
 * Issue collaboration, ownership/CODEOWNERS auto-assignment, resolve-in-release
 * regression gating, issue merging/unmerging, comments, activity log, tag
 * distributions, and saved searches.
 */

import { db } from '@stacksjs/database'
import { randomId } from './fingerprint'

export type IssuePriority = 'low' | 'medium' | 'high' | 'critical'
export type OwnershipMatcherType = 'path' | 'tag' | 'url' | 'type' | 'module'

export interface OwnershipRule {
  id?: string
  matcherType: OwnershipMatcherType
  pattern: string
  ownerEmail: string
  priority?: number
}

export interface OwnershipMatchContext {
  culprit?: string | null
  stack?: string | null
  url?: string | null
  errorType?: string | null
  tags?: Record<string, string> | null
}

const VALID_PRIORITIES = new Set<IssuePriority>(['low', 'medium', 'high', 'critical'])

const VALID_MATCHERS = new Set<OwnershipMatcherType>(['path', 'tag', 'url', 'type', 'module'])

export function isOwnershipMatcher(value: unknown): value is OwnershipMatcherType {
  return typeof value === 'string' && VALID_MATCHERS.has(value as OwnershipMatcherType)
}

export function isIssuePriority(value: unknown): value is IssuePriority {
  return typeof value === 'string' && VALID_PRIORITIES.has(value as IssuePriority)
}

function parseSemverTuple(raw: string): [number, number, number] | null {
  const clean = raw.trim().replace(/^[^0-9]*/, '')
  const m = clean.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/)
  if (!m)
    return null
  return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)]
}

/**
 * Compare two release strings. Returns >0 if `a > b`, <0 if `a < b`, 0 if equal.
 * Supports semver (`1.2.3`, `v2.0.0-beta.1`, `app@1.4.2`) with lexicographic fallback.
 */
export function compareReleaseVersions(a: string, b: string): number {
  const cleanA = String(a || '').trim()
  const cleanB = String(b || '').trim()
  if (cleanA === cleanB)
    return 0
  const semA = parseSemverTuple(cleanA)
  const semB = parseSemverTuple(cleanB)
  if (semA && semB) {
    for (let i = 0; i < 3; i++) {
      if (semA[i] !== semB[i])
        return semA[i]! - semB[i]!
    }
    const stripPrefix = (s: string) => s.replace(/^v/i, '')
    if (stripPrefix(cleanA) === stripPrefix(cleanB))
      return 0
  }
  return cleanA.localeCompare(cleanB)
}

/**
 * Determine whether an incoming event from `eventRelease` should reopen an issue
 * that was resolved in `resolvedInRelease`.
 *
 * - If `resolvedInRelease` is null/empty, any new event reopens (classic regression).
 * - If `resolvedInRelease` is `'next'`, only a release different from the issue's
 *   last seen release (when known) or any newer release triggers a regression.
 * - If `resolvedInRelease` is a version (e.g. `1.2.0`), events from `<= 1.2.0`
 *   stay resolved; events from `> 1.2.0` (e.g. `1.2.1` or `1.3.0`) reopen!
 */
export function shouldReopenForRelease(
  resolvedInRelease: string | null | undefined,
  eventRelease: string | null | undefined,
  priorRelease?: string | null,
): boolean {
  const target = String(resolvedInRelease ?? '').trim()
  if (!target)
    return true
  const ev = String(eventRelease ?? '').trim()
  if (!ev)
    return false
  if (target.toLowerCase() === 'next') {
    if (!priorRelease)
      return true
    return compareReleaseVersions(ev, priorRelease) > 0
  }
  return compareReleaseVersions(ev, target) > 0
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '__DOUBLE_STAR__')
    .replace(/\*/g, '[^/\\s()\'"]*')
    .replace(/__DOUBLE_STAR__/g, '[^\\s()\'"]*')
  return new RegExp(`(?:^|[/\\s('"])${escaped}(?:$|[/\\s)'":])`, 'i')
}

/** Parse GitHub `.github/CODEOWNERS` content into BugHQ path ownership rules. */
export function parseCodeowners(text: string): OwnershipRule[] {
  const rules: OwnershipRule[] = []
  let lineNo = 0
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    lineNo++
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line)
      continue
    const parts = line.split(/\s+/).filter(Boolean)
    if (parts.length < 2)
      continue
    const pattern = parts[0]!.replace(/^\/+/, '')
    const owner = parts[1]!
    if (!pattern || !owner)
      continue
    rules.push({
      matcherType: 'path',
      pattern,
      ownerEmail: owner,
      // CODEOWNERS gives later lines higher precedence
      priority: lineNo,
    })
  }
  return rules
}

/** Find the highest-priority ownership rule matching an incoming issue/event. */
export function matchOwnershipRule(rules: OwnershipRule[], ctx: OwnershipMatchContext): OwnershipRule | null {
  const sorted = [...rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  const pathText = `${ctx.culprit ?? ''}\n${ctx.stack ?? ''}`
  const urlText = String(ctx.url ?? '')
  const typeText = String(ctx.errorType ?? '')
  const tags = ctx.tags ?? {}

  for (const rule of sorted) {
    const pat = String(rule.pattern || '').trim()
    if (!pat)
      continue
    if (rule.matcherType === 'path' || rule.matcherType === 'module') {
      const re = globToRegex(pat)
      if (re.test(pathText))
        return rule
    }
    else if (rule.matcherType === 'url') {
      if (urlText.toLowerCase().includes(pat.toLowerCase()))
        return rule
    }
    else if (rule.matcherType === 'type') {
      if (typeText.toLowerCase() === pat.toLowerCase() || typeText.toLowerCase().includes(pat.toLowerCase()))
        return rule
    }
    else if (rule.matcherType === 'tag') {
      const idx = pat.indexOf(':')
      if (idx > 0) {
        const key = pat.slice(0, idx).trim()
        const val = pat.slice(idx + 1).trim()
        if (tags[key] != null && (val === '*' || String(tags[key]).toLowerCase() === val.toLowerCase()))
          return rule
      }
      else if (tags[pat] != null) {
        return rule
      }
    }
  }
  return null
}

/** Compute tag distribution histograms across an issue's events (Sentry Tags panel). */
export function computeTagDistributions(events: Array<Record<string, any>>): Array<{
  key: string
  total: number
  topValues: Array<{ value: string, count: number, pct: number }>
}> {
  const buckets = new Map<string, Map<string, number>>()
  const bump = (key: string, val: unknown): void => {
    const cleanVal = String(val ?? '').trim()
    if (!key || !cleanVal)
      return
    let map = buckets.get(key)
    if (!map) {
      map = new Map()
      buckets.set(key, map)
    }
    map.set(cleanVal, (map.get(cleanVal) ?? 0) + 1)
  }

  for (const ev of events) {
    bump('environment', ev.environment)
    bump('release', ev.release)
    bump('browser', ev.browser)
    bump('os', ev.os)
    bump('framework', ev.framework)
    let meta: Record<string, any> | null = null
    if (typeof ev.metadata === 'string' && ev.metadata.trim()) {
      try { meta = JSON.parse(ev.metadata) } catch {}
    }
    else if (ev.metadata && typeof ev.metadata === 'object') {
      meta = ev.metadata
    }
    if (meta?.tags && typeof meta.tags === 'object' && !Array.isArray(meta.tags)) {
      for (const [k, v] of Object.entries(meta.tags as Record<string, unknown>))
        bump(k, v)
    }
  }

  return [...buckets.entries()]
    .map(([key, map]) => {
      const total = [...map.values()].reduce((a, b) => a + b, 0)
      const topValues = [...map.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([value, count]) => ({
          value,
          count,
          pct: total > 0 ? Math.round((count / total) * 100) : 0,
        }))
      return { key, total, topValues }
    })
    .sort((a, b) => b.total - a.total)
}

export async function recordIssueActivity(input: {
  issueId: string
  projectId: string
  actorId?: number | null
  actorEmail?: string | null
  type: string
  data?: Record<string, unknown> | null
}): Promise<void> {
  try {
    await db.unsafe(
      `INSERT INTO issue_activities (id, issue_id, project_id, actor_id, actor_email, type, data)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        randomId(),
        input.issueId,
        input.projectId,
        input.actorId ?? null,
        input.actorEmail ?? null,
        input.type,
        input.data ? JSON.stringify(input.data) : null,
      ],
    )
  }
  catch {
    // Non-fatal on databases that have not yet run migration 0000000057
  }
}

export async function resolveAutoAssignee(projectId: string, ctx: OwnershipMatchContext): Promise<string | null> {
  try {
    const rows = await db.unsafe(
      `SELECT id, matcher_type, pattern, owner_email, priority
       FROM project_ownership_rules WHERE project_id = $1 ORDER BY priority DESC LIMIT 50`,
      [projectId],
    )
    if (!rows || rows.length === 0)
      return null
    const rules: OwnershipRule[] = rows.map((r: any) => ({
      id: String(r.id),
      matcherType: (r.matcher_type || 'path') as OwnershipMatcherType,
      pattern: String(r.pattern || ''),
      ownerEmail: String(r.owner_email || ''),
      priority: Number(r.priority ?? 0),
    }))
    return matchOwnershipRule(rules, ctx)?.ownerEmail ?? null
  }
  catch {
    return null
  }
}
