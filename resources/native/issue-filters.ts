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
import { matchesIssueSearchQuery } from '../functions/bughq-search'

export type IssueStatusFilter = 'unresolved' | 'snoozed' | 'resolved' | 'ignored' | 'all'
export type IssueLevelFilter = string

export interface IssueSeverityCounts {
  total: number
  fatal: number
  error: number
  warning: number
  other: number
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
  const kept: BugIssue[] = []
  for (const issue of issues) {
    if (!matchesStatusFilter(issue, filter.status))
      continue
    if (!anyLevel && issue.level !== filter.level)
      continue
    if (filter.query && !matchesIssueSearchQuery(issue, filter.query))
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
