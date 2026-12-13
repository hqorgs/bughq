/**
 * Discover Ad-Hoc Event Explorer, Aggregations, Custom Dashboards, and
 * formula-safe RFC-4180 CSV / JSON exports for BugHQ.
 */

export type DiscoverDataset = 'errors' | 'transactions' | 'sessions'

export interface DiscoverQueryOptions {
  dataset: DiscoverDataset
  groupBy?: string
  window?: '1h' | '24h' | '7d' | '14d' | '30d'
  limit?: number
}

const SAFE_GROUP_BY: Record<DiscoverDataset, Set<string>> = {
  errors: new Set(['severity', 'environment', 'release', 'error_type', 'browser', 'os', 'framework', 'category']),
  transactions: new Set(['name', 'op', 'status', 'environment', 'release', 'http_method']),
  sessions: new Set(['release', 'environment', 'platform', 'status']),
}

const WINDOW_INTERVALS: Record<string, string> = {
  '1h': '1 hour',
  '24h': '24 hours',
  '7d': '7 days',
  '14d': '14 days',
  '30d': '30 days',
}

export function normalizeDiscoverDataset(raw: unknown): DiscoverDataset {
  const v = String(raw || 'errors').toLowerCase().trim()
  if (v === 'transactions' || v === 'sessions')
    return v
  return 'errors'
}

export function resolveDiscoverWindowSql(raw: unknown): string {
  const key = String(raw || '24h').toLowerCase().trim()
  return WINDOW_INTERVALS[key] ?? '24 hours'
}

export function resolveDiscoverGroupColumn(dataset: DiscoverDataset, raw: unknown): string | null {
  const col = String(raw || '').toLowerCase().trim()
  if (!col)
    return null
  return SAFE_GROUP_BY[dataset].has(col) ? col : null
}

/**
 * Serialize rows to RFC-4180 CSV with spreadsheet formula-injection neutralization
 * (prefixing leading `=`, `+`, `-`, `@` with a single quote).
 */
export function toSafeCsv(rows: Array<Record<string, unknown>>, columns?: string[]): string {
  const cols = columns && columns.length > 0
    ? columns
    : (rows[0] ? Object.keys(rows[0]) : [])
  if (cols.length === 0)
    return ''

  const escapeCell = (val: unknown): string => {
    let text = val == null ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val))
    if (/^[=+\-@\t\r]/.test(text))
      text = `'${text}`
    if (/[",\r\n]/.test(text))
      return `"${text.replace(/"/g, '""')}"`
    return text
  }

  const lines = [cols.map(escapeCell).join(',')]
  for (const row of rows)
    lines.push(cols.map(c => escapeCell(row[c])).join(','))
  return `${lines.join('\n')}\n`
}
