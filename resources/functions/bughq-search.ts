/**
 * Sentry-style structured issue search query language and 24h / 14d sparkline
 * bucketing helpers, shared across backend SQL/API, Web, native macOS, and iOS.
 *
 * Examples:
 *   is:unresolved level:fatal assigned:me !culprit:vendor "maximum depth"
 *   is:unassigned priority:high env:production release:1.2.0
 */

export interface SearchFilterToken {
  key: string
  value: string
  negated: boolean
}

export interface ParsedIssueSearch {
  filters: SearchFilterToken[]
  textTerms: string[]
}

export interface SearchableIssue {
  id?: string
  title?: string
  errorType?: string
  error_type?: string
  culprit?: string
  level?: string
  status?: string
  priority?: string
  assigneeEmail?: string | null
  assignee_email?: string | null
  resolvedInRelease?: string | null
  resolved_in_release?: string | null
  environment?: string | null
  release?: string | null
  substatus?: string | null
  count?: number
}

/** Tokenize a Sentry-style search string while preserving quoted values. */
export function parseIssueSearchQuery(raw: string | null | undefined): ParsedIssueSearch {
  const input = String(raw || '').trim()
  if (!input)
    return { filters: [], textTerms: [] }

  const filters: SearchFilterToken[] = []
  const textTerms: string[] = []
  const tokenRe = /(!?)([a-zA-Z0-9_.]+):(?:"([^"]*)"|'([^']*)'|(\S+))|"([^"]+)"|'([^']+)'|(\S+)/g

  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(input)) !== null) {
    if (match[2]) {
      const negated = match[1] === '!'
      const key = match[2].toLowerCase()
      const value = (match[3] ?? match[4] ?? match[5] ?? '').trim()
      if (value)
        filters.push({ key, value, negated })
    }
    else {
      const term = (match[6] ?? match[7] ?? match[8] ?? '').trim()
      if (term)
        textTerms.push(term)
    }
  }

  return { filters, textTerms }
}

function matchSingleFilter(
  issue: SearchableIssue,
  filter: SearchFilterToken,
  currentUserEmail?: string,
): boolean {
  const key = filter.key
  const val = filter.value.toLowerCase()
  const status = String(issue.status || 'unresolved').toLowerCase()
  const level = String(issue.level || 'error').toLowerCase()
  const priority = String(issue.priority || 'medium').toLowerCase()
  const assignee = String(issue.assigneeEmail ?? issue.assignee_email ?? '').trim().toLowerCase()
  const errorType = String(issue.errorType ?? issue.error_type ?? '').toLowerCase()
  const culprit = String(issue.culprit ?? '').toLowerCase()
  const env = String(issue.environment ?? '').toLowerCase()
  const rel = String(issue.release ?? issue.resolvedInRelease ?? issue.resolved_in_release ?? '').toLowerCase()

  if (key === 'is') {
    if (val === 'assigned')
      return assignee.length > 0
    if (val === 'unassigned')
      return assignee.length === 0
    if (val === 'unresolved' || val === 'resolved' || val === 'ignored' || val === 'snoozed')
      return status === val
    return String(issue.substatus ?? '').toLowerCase() === val
  }
  if (key === 'level' || key === 'severity')
    return level === val
  if (key === 'priority')
    return priority === val
  if (key === 'assigned' || key === 'assignee') {
    if (val === 'none' || val === 'unassigned')
      return assignee.length === 0
    if (val === 'me' && currentUserEmail)
      return assignee === currentUserEmail.toLowerCase()
    return assignee.includes(val)
  }
  if (key === 'type' || key === 'error.type')
    return errorType.includes(val)
  if (key === 'culprit' || key === 'file')
    return culprit.includes(val)
  if (key === 'env' || key === 'environment')
    return env ? env === val : true
  if (key === 'release')
    return rel ? rel.includes(val) : false
  if (key === 'has') {
    if (val === 'assignee' || val === 'assigned')
      return assignee.length > 0
    if (val === 'release')
      return rel.length > 0
    return true
  }
  if (key === 'count' || key === 'events') {
    const count = Number(issue.count ?? 0)
    const numMatch = val.match(/^(>=|<=|>|<)?(\d+)$/)
    if (!numMatch)
      return true
    const op = numMatch[1] || '>='
    const target = Number(numMatch[2])
    if (op === '>')
      return count > target
    if (op === '<')
      return count < target
    if (op === '<=')
      return count <= target
    return count >= target
  }
  return true
}

/** Evaluate a parsed Sentry-style search query against an issue object. */
export function matchesIssueSearchQuery(
  issue: SearchableIssue,
  queryOrParsed: string | ParsedIssueSearch,
  options: { currentUserEmail?: string } = {},
): boolean {
  const parsed = typeof queryOrParsed === 'string' ? parseIssueSearchQuery(queryOrParsed) : queryOrParsed
  for (const filter of parsed.filters) {
    const ok = matchSingleFilter(issue, filter, options.currentUserEmail)
    if (filter.negated ? ok : !ok)
      return false
  }
  if (parsed.textTerms.length > 0) {
    const hay = `${issue.title ?? ''} ${issue.errorType ?? issue.error_type ?? ''} ${issue.culprit ?? ''} ${issue.assigneeEmail ?? issue.assignee_email ?? ''}`.toLowerCase()
    for (const term of parsed.textTerms) {
      if (term.startsWith('!') && term.length > 1) {
        if (hay.includes(term.slice(1).toLowerCase()))
          return false
      }
      else if (!hay.includes(term.toLowerCase())) {
        return false
      }
    }
  }
  return true
}

export interface IssueSparkline {
  buckets: number[]
  heights: number[]
  max: number
  total: number
}

/**
 * Compute fixed-width occurrence sparkline buckets over a trailing time window
 * (default: 24 hourly buckets across the last 24 hours).
 */
export function buildIssueSparkline(
  timestamps: Array<string | number | Date>,
  bucketCount = 24,
  windowHours = 24,
  nowMs = Date.now(),
): IssueSparkline {
  const count = Math.max(4, Math.min(30, Math.floor(bucketCount)))
  const windowMs = Math.max(1, windowHours) * 3_600_000
  const stepMs = windowMs / count
  const startMs = nowMs - windowMs
  const buckets = Array.from({ length: count }, () => 0)

  for (const raw of timestamps) {
    const ts = raw instanceof Date ? raw.getTime() : (typeof raw === 'number' ? raw : Date.parse(String(raw)))
    if (!Number.isFinite(ts) || ts < startMs || ts > nowMs + stepMs)
      continue
    const idx = Math.min(count - 1, Math.max(0, Math.floor((ts - startMs) / stepMs)))
    buckets[idx] = (buckets[idx] ?? 0) + 1
  }

  return normalizeSparklineBuckets(buckets)
}

/** Normalize raw numeric bucket counts into 0..100 visual bar heights. */
export function normalizeSparklineBuckets(buckets: number[]): IssueSparkline {
  const clean = buckets.map(n => Math.max(0, Math.floor(Number(n) || 0)))
  const max = Math.max(0, ...clean)
  const total = clean.reduce((a, b) => a + b, 0)
  const heights = clean.map(n => (max > 0 && n > 0 ? Math.max(14, Math.round((n / max) * 100)) : 6))
  return { buckets: clean, heights, max, total }
}
