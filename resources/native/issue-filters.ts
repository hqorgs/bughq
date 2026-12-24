/**
 * Status and severity checks for the native issue screens.
 *
 * These are plain loops in module-level functions on purpose. In the zig-js
 * build the Mac app ships with, a string literal inside a callback that is
 * recreated on every run (`list.filter(i => i.level === 'error')`) can stop
 * comparing equal to the same text once a refresh has run. The Issues list then
 * went empty while the Open count stayed right. Literals in functions that are
 * created once keep comparing correctly, so keep string checks here and out of
 * inline callbacks.
 */
import type { BugIssue } from './bug-client'
import { matchesIssueSearchQuery, parseIssueSearchQuery } from '../functions/bughq-search'

export type IssueStatusFilter = 'unresolved' | 'snoozed' | 'resolved' | 'ignored' | 'all'
export type IssueLevelFilter = string

export interface IssueSeverityCounts {
  total: number
  fatal: number
  error: number
  warning: number
  other: number
}

export interface IssuePriorityCounts {
  total: number
  critical: number
  high: number
  medium: number
  low: number
}

export interface FormattedCulprit {
  symbol: string
  location: string
  compact: string
}

type HasStatus = Pick<BugIssue, 'status'>

/** Open means it still needs attention: not resolved, ignored or snoozed. */
export function isOpenIssue(issue: HasStatus): boolean {
  return issue.status !== 'resolved' && issue.status !== 'ignored' && issue.status !== 'snoozed'
}

export function matchesStatusFilter(issue: HasStatus, filter: IssueStatusFilter): boolean {
  if (filter === 'all')
    return true
  if (filter === 'unresolved')
    return isOpenIssue(issue)
  return issue.status === filter
}

export function filterIssues(
  issues: BugIssue[],
  filter: { status: IssueStatusFilter, level: IssueLevelFilter, query: string },
): BugIssue[] {
  const anyLevel = filter.level === 'all'
  const parsedQuery = filter.query ? parseIssueSearchQuery(filter.query) : null
  const kept: BugIssue[] = []
  for (const issue of issues) {
    if (!matchesStatusFilter(issue, filter.status))
      continue
    if (!anyLevel && issue.level !== filter.level)
      continue
    if (parsedQuery && !matchesIssueSearchQuery(issue, parsedQuery))
      continue
    kept.push(issue)
  }
  return kept
}

/** Everything a bulk resolve would touch. */
export function notResolvedIssues(issues: BugIssue[]): BugIssue[] {
  const kept: BugIssue[] = []
  for (const issue of issues) {
    if (issue.status !== 'resolved')
      kept.push(issue)
  }
  return kept
}

/** Issues that can still be burning. Snoozed ones count, since they keep receiving events. */
export function activeIssues(issues: BugIssue[]): BugIssue[] {
  const kept: BugIssue[] = []
  for (const issue of issues) {
    if (issue.status !== 'resolved' && issue.status !== 'ignored')
      kept.push(issue)
  }
  return kept
}

/** Open issues by severity. An issue without a level counts as an error. */
export function countSeverities(issues: BugIssue[]): IssueSeverityCounts {
  const counts: IssueSeverityCounts = { total: 0, fatal: 0, error: 0, warning: 0, other: 0 }
  for (const issue of issues) {
    if (!isOpenIssue(issue))
      continue
    counts.total++
    if (issue.level === 'fatal')
      counts.fatal++
    else if (issue.level === 'error' || !issue.level)
      counts.error++
    else if (issue.level === 'warning')
      counts.warning++
    else
      counts.other++
  }
  return counts
}

/** Open issues by priority tier, kept in a module-level loop for zig-js safety. */
export function countPriorities(issues: BugIssue[]): IssuePriorityCounts {
  const counts: IssuePriorityCounts = { total: 0, critical: 0, high: 0, medium: 0, low: 0 }
  for (const issue of issues) {
    if (!isOpenIssue(issue))
      continue
    counts.total++
    const p = issue.priority || (issue.level === 'fatal' ? 'critical' : issue.level === 'error' ? 'high' : 'medium')
    if (p === 'critical')
      counts.critical++
    else if (p === 'high')
      counts.high++
    else if (p === 'low')
      counts.low++
    else
      counts.medium++
  }
  return counts
}

/** Compact a long filesystem path to its tail segments (`.../core/api/src/resource.ts`). */
export function compactFilePath(raw: string, tailSegments = 3): string {
  const text = String(raw || '').trim()
  if (!text)
    return ''
  const parts = text.split('/').filter(Boolean)
  if (parts.length <= tailSegments + 1)
    return text
  const prefix = text.startsWith('~/') ? '~/' : ''
  return `${prefix}.../${parts.slice(-tailSegments).join('/')}`
}

/**
 * Split a raw culprit string like `resolveValue (~/Code/stacks/.../resource.ts:142)`
 * into a clean symbol name, compact file location, and one-line summary so rows never
 * truncate mid-directory with an unclosed parenthesis.
 */
export function formatCulpritDisplay(
  rawCulprit: string | null | undefined,
  abbreviate?: (raw: string) => string,
): FormattedCulprit {
  const trimmed = String(rawCulprit || '').trim()
  if (!trimmed)
    return { symbol: '', location: '', compact: '' }
  const normalized = abbreviate ? abbreviate(trimmed) : trimmed
  const paren = normalized.match(/^([^(]+?)\s*\(([^)]+)\)\s*$/)
  if (paren) {
    const symbol = (paren[1] ?? '').trim()
    const rawLoc = (paren[2] ?? '').trim()
    const loc = abbreviate ? abbreviate(rawLoc) : rawLoc
    const shortLoc = compactFilePath(loc, 3)
    return {
      symbol,
      location: shortLoc,
      compact: symbol && shortLoc ? `${symbol} · ${shortLoc}` : (symbol || shortLoc),
    }
  }
  const shortText = normalized.includes('/') ? compactFilePath(normalized, 3) : normalized
  return {
    symbol: shortText,
    location: '',
    compact: shortText,
  }
}
