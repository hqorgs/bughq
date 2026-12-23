import { db } from '@stacksjs/database'

/*
 * The dashboard's trend bars, sparklines and "Needs attention" picks. Its own
 * module because dashboard.stx's server block had grown past what the
 * template checker will analyse (TS2563), and because none of this needs the
 * page: it takes a project id and returns plain data.
 */

const HOUR_MS = 3600_000
const DAY_MS = 86400_000

// The distinct-user key, as attachEventFacets computes it: the object-shaped
// guard keeps one malformed row from aborting the statement.
const USER_KEY_SQL = `CASE WHEN user_context ~ '^\\s*\\{'
  THEN COALESCE(user_context::jsonb ->> 'id', user_context::jsonb ->> 'email', user_context::jsonb ->> 'username', user_context)
END`

/**
 * ISO hour prefixes ('2026-12-23T10') for the last 24 hours, oldest first.
 * error_events.timestamp is an ISO-8601 UTC string, so a prefix IS its bucket
 * and the comparison stays on the (project_id, timestamp) index.
 */
function hourKeys(): string[] {
  const now = Date.now()
  return Array.from({ length: 24 }, (_, n) => new Date(now - (23 - n) * HOUR_MS).toISOString().slice(0, 13))
}

/** ISO day prefixes ('2026-12-23') for the last 14 days, oldest first. */
function dayKeys(): string[] {
  const now = Date.now()
  return Array.from({ length: 14 }, (_, n) => new Date(now - (13 - n) * DAY_MS).toISOString().slice(0, 10))
}

/**
 * A series as bar heights in px. The peak fills `max`; anything non-zero keeps
 * at least 3px so a single event is visible; zero is a 2px stub, which the
 * template paints muted. Heights only, so no count leaks into markup it was
 * not already in.
 */
function toBars(values: number[], max: number): number[] {
  const peak = Math.max(0, ...values)
  return values.map(v => (v > 0 && peak > 0 ? Math.max(3, Math.round((v / peak) * max)) : 2))
}

/** Hourly event counts over the last 24 hours for these issues, as bar heights. */
export async function hourlySparks(ids: string[], max: number): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>()
  if (!ids.length)
    return out
  const keys = hourKeys()
  const slots = ids.map((_, n) => `$${n + 2}`).join(', ')
  const rows = ((await db.unsafe(
    `SELECT issue_id, substr(timestamp, 1, 13) AS hour, COUNT(*)::int AS n
       FROM error_events WHERE timestamp >= $1 AND issue_id IN (${slots})
      GROUP BY issue_id, hour`,
    [`${keys[0]}:00:00.000Z`, ...ids],
  )) as unknown as Array<{ issue_id: string, hour: string, n: number }>) ?? []
  const byIssue = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const id = String(r.issue_id)
    if (!byIssue.has(id))
      byIssue.set(id, new Map())
    byIssue.get(id)?.set(String(r.hour), Number(r.n))
  }
  for (const id of ids)
    out.set(id, toBars(keys.map(k => byIssue.get(id)?.get(k) ?? 0), max))
  return out
}

/**
 * One issue's last 24 hours for the issue page's chart: bar heights scaled to
 * `max`, plus the raw total and the busiest hour for the caption beside it.
 */
export async function issueHourly(issueId: string, max: number): Promise<{ bars: number[], total: number, peak: number }> {
  const keys = hourKeys()
  const rows = ((await db.unsafe(
    `SELECT substr(timestamp, 1, 13) AS hour, COUNT(*)::int AS n
       FROM error_events WHERE issue_id = $1 AND timestamp >= $2
      GROUP BY hour`,
    [issueId, `${keys[0]}:00:00.000Z`],
  )) as unknown as Array<{ hour: string, n: number }>) ?? []
  const byHour = new Map(rows.map(r => [String(r.hour), Number(r.n)]))
  const counts = keys.map(k => byHour.get(k) ?? 0)
  return { bars: toBars(counts, max), total: counts.reduce((a, b) => a + b, 0), peak: Math.max(0, ...counts) }
}

/**
 * The stat cards' 14-day trends. Fixed to the last 14 days whatever the range
 * tabs say: a trend has to keep one window to be read as a trend, and each
 * card's caption says which window its figure covers.
 */
export interface DashboardTrend {
  newPerDay: number[]
  eventsPerDay: number[]
  usersPerDay: number[]
  new24: number
  events24: number
  users14: number
}

export const EMPTY_TREND: DashboardTrend = { newPerDay: [], eventsPerDay: [], usersPerDay: [], new24: 0, events24: 0, users14: 0 }

/**
 * The trends, plus "Needs attention": at most one card each for a fatal that
 * fired today, an issue first seen today, and one whose last 24 hours run well
 * above its week. Unresolved and unsnoozed only, and across the whole project
 * rather than one page of it, since the point is what you would otherwise
 * scroll past.
 */
export async function loadTrendsAndAttention(projectId: string): Promise<{ trend: DashboardTrend, attention: DashboardAttention[] }> {
  const days = dayKeys()
  const since14 = `${days[0]}T00:00:00.000Z`
  const since24 = new Date(Date.now() - DAY_MS).toISOString()
  const since7 = new Date(Date.now() - 7 * DAY_MS).toISOString()

  const eventDays = ((await db.unsafe(
    `SELECT substr(timestamp, 1, 10) AS day, COUNT(*)::int AS events, COUNT(DISTINCT ${USER_KEY_SQL})::int AS users
       FROM error_events WHERE project_id = $1 AND timestamp >= $2 GROUP BY day`,
    [projectId, since14],
  )) as unknown as Array<{ day: string, events: number, users: number }>) ?? []
  const totals: any = (await db.unsafe(
    `SELECT COUNT(DISTINCT ${USER_KEY_SQL})::int AS users, COUNT(*) FILTER (WHERE timestamp >= $3)::int AS events24
       FROM error_events WHERE project_id = $1 AND timestamp >= $2`,
    [projectId, since14, since24],
  ))?.[0]
  const issueDays = ((await db.unsafe(
    `SELECT substr(first_seen, 1, 10) AS day, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE first_seen >= $3)::int AS last24
       FROM issues WHERE project_id = $1 AND first_seen >= $2 GROUP BY day`,
    [projectId, since14, since24],
  )) as unknown as Array<{ day: string, n: number, last24: number }>) ?? []

  const ev = new Map(eventDays.map(r => [String(r.day), r]))
  const nw = new Map(issueDays.map(r => [String(r.day), Number(r.n)]))
  const trend: DashboardTrend = {
    eventsPerDay: toBars(days.map(d => Number(ev.get(d)?.events ?? 0)), 28),
    usersPerDay: toBars(days.map(d => Number(ev.get(d)?.users ?? 0)), 28),
    newPerDay: toBars(days.map(d => nw.get(d) ?? 0), 28),
    new24: issueDays.reduce((sum, r) => sum + Number(r.last24 ?? 0), 0),
    events24: Number(totals?.events24 ?? 0),
    users14: Number(totals?.users ?? 0),
  }

  const candidates = ((await db.unsafe(
    `SELECT i.id, i.title, i.culprit, i.error_type, i.level, i.count, i.first_seen, i.last_seen,
            COUNT(*) FILTER (WHERE e.timestamp >= $2)::int AS last24,
            COUNT(*) FILTER (WHERE e.timestamp < $2)::int AS prior
       FROM issues i
       JOIN error_events e ON e.issue_id = i.id AND e.timestamp >= $3
      WHERE i.project_id = $1 AND i.status = 'unresolved'
        AND (i.snoozed_until IS NULL OR i.snoozed_until <= NOW())
      GROUP BY i.id
     HAVING COUNT(*) FILTER (WHERE e.timestamp >= $2) > 0
      ORDER BY last24 DESC, i.last_seen DESC
      LIMIT 200`,
    [projectId, since24, since7],
  )) as unknown as Array<{ id: string, title: string, culprit: string | null, error_type: string | null, level: string | null, count: number, first_seen: string | null, last_seen: string | null, last24: number, prior: number }>) ?? []

  const picked: Array<{ row: typeof candidates[number], reason: string, tone: DashboardAttention['tone'] }> = []
  const taken = new Set<string>()
  const pick = (row: typeof candidates[number] | undefined, reason: string, tone: DashboardAttention['tone']): void => {
    if (!row || taken.has(String(row.id)))
      return
    taken.add(String(row.id))
    picked.push({ row, reason, tone })
  }
  pick(candidates.find(r => r.level === 'fatal'), 'Fatal', 'fatal')
  pick(candidates.find(r => !taken.has(String(r.id)) && !!r.first_seen && r.first_seen >= since24), 'New today', 'new')
  // Six prior days against one: "spiking" means today runs at three times its
  // daily average or more, with enough volume (5+) that it is not one retry.
  const spike = candidates.find((r) => {
    if (taken.has(String(r.id)) || Number(r.last24) < 5)
      return false
    const daily = Number(r.prior) / 6
    return Number(r.last24) >= 3 * Math.max(1, daily)
  })
  if (spike) {
    const ratio = Math.round(Number(spike.last24) / Math.max(1, Number(spike.prior) / 6))
    pick(spike, `Spiking ${ratio}x`, 'spike')
  }

  const sparks = await hourlySparks(picked.map(p => String(p.row.id)), 32)
  const attention: DashboardAttention[] = picked.map(({ row, reason, tone }) => ({
    id: String(row.id),
    reason,
    tone,
    title: String(row.title || ''),
    culprit: String(row.culprit || row.error_type || ''),
    errorType: String(row.error_type || 'Error'),
    level: String(row.level || 'error').toLowerCase(),
    count: Number(row.count || 0),
    last24: Number(row.last24 || 0),
    lastSeen: row.last_seen ? String(row.last_seen) : null,
    seen: fromNow(row.last_seen ? String(row.last_seen) : null),
    countLabel: `${Number(row.last24 || 0).toLocaleString()} ${Number(row.last24) === 1 ? 'event' : 'events'} in 24h`,
    spark: sparks.get(String(row.id)) ?? [],
  }))
  return { trend, attention }
}

/**
 * Who is signed in, for the account button. `name` is on users everywhere;
 * `avatar` exists only where social login added it (MeAction's note), so it
 * gets its own tolerated statement and the button falls back to initials.
 */
export async function loadViewer(userId: number, email: string): Promise<{ viewerLabel: string, viewerInitials: string, viewerAvatar: string }> {
  let name = ''
  let avatar = ''
  try {
    name = String((await db.unsafe('SELECT name FROM users WHERE id = $1 LIMIT 1', [userId]))?.[0]?.name || '').trim()
  }
  catch {
    name = ''
  }
  try {
    const raw = String((await db.unsafe('SELECT avatar FROM users WHERE id = $1 LIMIT 1', [userId]))?.[0]?.avatar || '')
    // Only an absolute https URL is drawn; anything else stays initials.
    avatar = /^https:\/\//.test(raw) ? raw : ''
  }
  catch {
    avatar = ''
  }
  const words = name.split(/\s+/).filter(Boolean)
  return {
    viewerLabel: words[0] || email.split('@')[0] || 'Account',
    viewerInitials: (words.length ? words.slice(0, 2).map(w => w.charAt(0)).join('') : email.charAt(0) || 'A').toUpperCase(),
    viewerAvatar: avatar,
  }
}

/**
 * A bar series as markup, for `{!! !!}`. Built here rather than as a template
 * loop because three nested loops pushed dashboard.stx past what the template
 * checker will analyse (TS2563). Safe to emit raw: every value is a number this
 * module computed, never anything an event or a user supplied.
 */
export function sparkSpans(bars: number[]): string {
  return bars.map((h) => {
    const px = Math.max(0, Math.round(Number(h) || 0))
    return `<span${px > 2 ? '' : ' class="zero"'} style="height: ${px}px"></span>`
  }).join('')
}

/** "3m ago" from an ISO timestamp, as the dashboard rows say it. */
function fromNow(iso: string | null): string {
  if (!iso)
    return 'never'
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60)
    return `${s}s ago`
  if (s < 3600)
    return `${Math.floor(s / 60)}m ago`
  if (s < 86400)
    return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
