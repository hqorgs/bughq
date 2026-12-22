/**
 * A filter on an event's tags for the issues list (#61): `?tag=team:42` keeps
 * the issues that have at least one event tagged `team` = `42` in the window
 * (`?since=14d`, at most 90 days), so an app can show one account's errors.
 */
export interface IssueTagFilter {
  key: string
  value: string
  days: number
}

const TAG_KEY = /^[\w.-]{1,64}$/
const DEFAULT_DAYS = 14
const MAX_DAYS = 90

/** Reads `tag` (`key:value`) and `since` (`<n>d`) from a query; null when there is no usable tag. */
export function parseIssueTagFilter(query: Record<string, unknown> | undefined): IssueTagFilter | null {
  const raw = String(query?.tag ?? '').trim()
  const at = raw.indexOf(':')
  if (at <= 0)
    return null
  const key = raw.slice(0, at)
  const value = raw.slice(at + 1)
  if (!TAG_KEY.test(key) || value === '' || value.length > 200)
    return null
  const since = /^(\d{1,3})d$/.exec(String(query?.since ?? '').trim())
  const days = since ? Math.min(Math.max(Number(since[1]), 1), MAX_DAYS) : DEFAULT_DAYS
  return { key, value, days }
}

/**
 * The join that limits `issues` to those with a matching event in the window,
 * with how many such events there were and the latest. Its parameters are
 * numbered from `$<first>`; event metadata is the JSON `buildMetadata` wrote,
 * with the tags under `tags`.
 */
export function issueTagFilterSql(filter: IssueTagFilter, first: number): { join: string, columns: string, params: unknown[] } {
  const key = `$${first}`
  const value = `$${first + 1}`
  const days = `$${first + 2}`
  return {
    join: [
      'JOIN (SELECT issue_id AS tagged_issue_id, COUNT(*)::int AS tag_count, MAX(timestamp) AS tag_last_seen',
      '        FROM error_events',
      '       WHERE project_id = $1',
      `         AND timestamp >= NOW() - make_interval(days => ${days}::int)`,
      '         AND metadata IS NOT NULL',
      `         AND (metadata::jsonb -> 'tags' ->> ${key}::text) = ${value}::text`,
      '       GROUP BY issue_id) tagged ON tagged.tagged_issue_id = issues.id',
    ].join('\n'),
    columns: ', tagged.tag_count, tagged.tag_last_seen',
    params: [filter.key, filter.value, filter.days],
  }
}
