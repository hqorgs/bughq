export const ISSUE_STATUSES = ['unresolved', 'resolved', 'ignored'] as const
export type IssueStatus = typeof ISSUE_STATUSES[number]

const SNOOZE_PRESETS = {
  '1h': 60 * 60 * 1000,
  '4h': 4 * 60 * 60 * 1000,
  '1d': 24 * 60 * 60 * 1000,
  '1w': 7 * 24 * 60 * 60 * 1000,
} as const

/** The snooze lengths the server accepts, shortest first. Clients offer these, not their own. */
export const SNOOZE_DURATIONS = Object.keys(SNOOZE_PRESETS) as Array<keyof typeof SNOOZE_PRESETS>

export function isIssueStatus(value: unknown): value is IssueStatus {
  return typeof value === 'string' && ISSUE_STATUSES.includes(value as IssueStatus)
}

export function statusAfterOccurrence(status: unknown): IssueStatus {
  return status === 'resolved' || !isIssueStatus(status) ? 'unresolved' : status
}

export function snoozedUntil(preset: unknown, now = Date.now()): string | null {
  if (typeof preset !== 'string' || !(preset in SNOOZE_PRESETS))
    return null
  return new Date(now + SNOOZE_PRESETS[preset as keyof typeof SNOOZE_PRESETS]).toISOString()
}

/**
 * Whether an issue's own alerts are muted: it was ignored, or it is snoozed
 * and the snooze has not run out. New-issue and regression alerts cannot reach
 * a muted issue anyway (it exists and is not resolved), so this gates the
 * per-event threshold rules, which used to page for both.
 */
export function alertsMuted(issue: { status?: unknown, snoozed_until?: unknown } | null | undefined, now = Date.now()): boolean {
  if (!issue)
    return false
  if (issue.status === 'ignored')
    return true
  const until = issue.snoozed_until
  if (until === null || until === undefined || until === '')
    return false
  const at = until instanceof Date ? until.getTime() : new Date(String(until)).getTime()
  return Number.isFinite(at) && at > now
}

/** The most issue ids one bulk status change may name. */
export const MAX_BULK_TRIAGE = 200

/**
 * The ids a bulk request names: strings, de-duplicated, in the order given.
 * Null when the body is not a non-empty list of ids within the limit, so the
 * route answers 400 instead of updating part of a malformed request.
 */
export function bulkIssueIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BULK_TRIAGE)
    return null
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || !/^[\w-]{1,64}$/.test(entry))
      return null
    if (!ids.includes(entry))
      ids.push(entry)
  }
  return ids
}
