import type { WebviewAgentModule } from '@stacksjs/desktop-build'
import type { DeepLinkIntent } from './profiles'
import process from 'node:process'
import { createProfileManager, maskKey, normalizeHost, parseDeepLink } from './profiles'
import { defaultScanRoots } from './local-discovery'
import { openLocalSourceInEditor, readLocalSourceSnippetAsync } from './local-source'
import type { PreferredEditor } from '../../resources/functions/bughq-issues'

export interface BugHqDesktopAgentOptions {
  dataDir: string
  env?: Record<string, string | undefined>
  fetcher?: typeof fetch
  stacksRegistryPath?: string
}

const DEFAULT_URL = 'https://bughq.org'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  })
}

interface NormalizedIssue {
  id: string
  title: string
  culprit: string
  errorType: string
  level: string
  status: string
  count: number
  firstSeen: string | null
  lastSeen: string | null
}

function normalizeIssue(raw: Record<string, unknown>): NormalizedIssue {
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? 'Untitled error'),
    culprit: String(raw.culprit ?? ''),
    errorType: String(raw.error_type ?? raw.errorType ?? 'Error'),
    level: String(raw.level ?? 'error').toLowerCase(),
    status: String(raw.status ?? 'unresolved').toLowerCase(),
    count: Number(raw.count ?? 1) || 0,
    firstSeen: raw.first_seen ? String(raw.first_seen) : (raw.firstSeen ? String(raw.firstSeen) : null),
    lastSeen: raw.last_seen ? String(raw.last_seen) : (raw.lastSeen ? String(raw.lastSeen) : null),
  }
}

function buildAggregates(issues: NormalizedIssue[]) {
  const now = Date.now()
  const dayMs = 86_400_000
  let unresolved = 0
  let resolved = 0
  let ignored = 0
  let last24h = 0
  let totalEvents = 0

  const levelMap = new Map<string, number>()
  const typeMap = new Map<string, { type: string, issues: number, events: number }>()
  const culpritMap = new Map<string, { culprit: string, issues: number, events: number }>()

  const dayBuckets: Array<{ day: string, label: string, count: number }> = []
  const dayIndex = new Map<string, number>()
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * dayMs)
    const key = d.toISOString().slice(0, 10)
    dayIndex.set(key, dayBuckets.length)
    dayBuckets.push({
      day: key,
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
      count: 0,
    })
  }

  for (const issue of issues) {
    if (issue.status === 'resolved')
      resolved++
    else if (issue.status === 'ignored')
      ignored++
    else
      unresolved++

    totalEvents += issue.count
    levelMap.set(issue.level, (levelMap.get(issue.level) ?? 0) + 1)

    const typeEntry = typeMap.get(issue.errorType) ?? { type: issue.errorType, issues: 0, events: 0 }
    typeEntry.issues++
    typeEntry.events += issue.count
    typeMap.set(issue.errorType, typeEntry)

    const culpritName = issue.culprit || 'unknown location'
    const culpritEntry = culpritMap.get(culpritName) ?? { culprit: culpritName, issues: 0, events: 0 }
    culpritEntry.issues++
    culpritEntry.events += issue.count
    culpritMap.set(culpritName, culpritEntry)

    if (issue.lastSeen) {
      const ts = new Date(issue.lastSeen).getTime()
      if (!Number.isNaN(ts)) {
        if (now - ts <= dayMs)
          last24h++
        const bucketIdx = dayIndex.get(new Date(ts).toISOString().slice(0, 10))
        if (bucketIdx !== undefined)
          dayBuckets[bucketIdx].count += issue.count
      }
    }
  }

  return {
    counts: {
      total: issues.length,
      unresolved,
      resolved,
      ignored,
      last24h,
      totalEvents,
    },
    byLevel: ['fatal', 'error', 'warning', 'info'].map(level => ({
      level,
      count: levelMap.get(level) ?? 0,
    })),
    byErrorType: [...typeMap.values()].sort((a, b) => b.events - a.events).slice(0, 6),
    topCulprits: [...culpritMap.values()].sort((a, b) => b.events - a.events).slice(0, 6),
    activityBuckets: dayBuckets,
  }
}

export function createBugHqDesktopAgent(options: BugHqDesktopAgentOptions) {
  const fetcher = options.fetcher ?? globalThis.fetch
  const profiles = createProfileManager({
    service: 'bughq',
    defaultUrl: DEFAULT_URL,
    dataDir: options.dataDir,
    env: options.env ?? process.env,
    envMapping: { urlKey: 'BUGHQ_URL', readKeyKey: 'BUGHQ_READ_KEY', projectKey: 'BUGHQ_PROJECT_ID', defaultName: 'BugHQ' },
    stacksRegistryPath: options.stacksRegistryPath,
  })
  let pendingIntent: DeepLinkIntent | null = null

  function applyDeepLink(url: string | undefined): void {
    const intent = parseDeepLink(url)
    if (!intent)
      return
    if (intent.profileId)
      profiles.selectProfile(intent.profileId)
    pendingIntent = intent
  }

  async function apiGet(host: string, path: string, readKey: string): Promise<{ status: number, ok: boolean, body: any }> {
    const res = await fetcher(`${host}${path}`, {
      headers: {
        Authorization: `Bearer ${readKey}`,
        Accept: 'application/json',
      },
    })
    const body = await res.json().catch(() => null)
    return { status: res.status, ok: res.ok, body }
  }

  async function handle(request: Request): Promise<Response | undefined> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/__desktop/'))
      return undefined

    if (request.method === 'GET' && url.pathname === '/__desktop/intent') {
      const intent = pendingIntent
      pendingIntent = null
      return json({ intent })
    }

    if (request.method === 'GET' && url.pathname === '/__desktop/state') {
      const active = profiles.activeProfile()
      const list = profiles.summaries()
      return json({
        connected: Boolean(active),
        url: active?.url ?? DEFAULT_URL,
        project: active?.project ?? '',
        projectName: active?.name ?? '',
        keyHint: active ? maskKey(active.readKey) : '',
        activeProfileId: list.activeId,
        profiles: list.profiles,
      })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/profiles/select') {
      const payload = await request.json().catch(() => null) as { id?: string } | null
      if (!payload?.id)
        return json({ error: 'Profile id is required.' }, 400)
      const selected = profiles.selectProfile(payload.id)
      if (!selected)
        return json({ error: 'Profile not found.' }, 404)
      return json({ ok: true, activeProfileId: selected.id, profiles: profiles.summaries().profiles })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/config') {
      const payload = await request.json().catch(() => null) as { url?: string, readKey?: string, project?: string, name?: string } | null
      let host: string
      try {
        host = normalizeHost(payload?.url, DEFAULT_URL)
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Invalid BugHQ URL.' }, 400)
      }
      const readKey = String(payload?.readKey ?? '').trim()
      const project = String(payload?.project ?? '').trim()
      if (!project)
        return json({ error: 'Project ID is required (for example stacks-56d0ce).' }, 400)
      if (!readKey)
        return json({ error: 'Read key is required.' }, 400)

      const check = await apiGet(host, `/api/projects/${encodeURIComponent(project)}/issues`, readKey).catch((err: unknown) => ({
        status: 0,
        ok: false,
        body: { error: err instanceof Error ? err.message : 'Could not reach BugHQ.' },
      }))
      if (!check.ok) {
        const message = check.status === 401 || check.status === 403
          ? 'BugHQ rejected that read key for this project. Verify both Project ID and read key.'
          : (check.body?.error || `Could not verify BugHQ project (HTTP ${check.status || 'network'}).`)
        return json({ error: message }, check.status === 401 ? 401 : 502)
      }

      const saved = profiles.saveProfile({
        url: host,
        readKey,
        project,
        name: payload?.name?.trim() || project,
      })
      return json({ ok: true, connected: true, url: saved.url, project: saved.project, keyHint: maskKey(saved.readKey), activeProfileId: saved.id, profiles: profiles.summaries().profiles })
    }

    if (request.method === 'DELETE' && (url.pathname === '/__desktop/config' || url.pathname === '/__desktop/profiles')) {
      profiles.removeProfile(url.searchParams.get('id') || undefined)
      const list = profiles.summaries()
      return json({ ok: true, connected: Boolean(profiles.activeProfile()), activeProfileId: list.activeId, profiles: list.profiles })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/connect/start') {
      const payload = await request.json().catch(() => ({})) as { url?: string, app?: string }
      let host: string
      try {
        host = normalizeHost(payload.url, DEFAULT_URL)
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Invalid URL.' }, 400)
      }
      try {
        const res = await fetcher(`${host}/api/cli/connect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ app: payload.app || 'BugHQ Desktop' }),
        })
        const body = await res.json().catch(() => null) as any
        if (!res.ok || !body?.code)
          return json({ error: body?.error || `Connect request failed (HTTP ${res.status}).` }, 502)
        return json({
          host,
          code: String(body.code),
          approveUrl: String(body.approveUrl),
          confirmCode: String(body.confirmCode ?? ''),
        })
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Could not reach BugHQ.' }, 502)
      }
    }

    if (request.method === 'GET' && url.pathname === '/__desktop/connect/poll') {
      const code = url.searchParams.get('code') ?? ''
      let host: string
      try {
        host = normalizeHost(url.searchParams.get('url'), DEFAULT_URL)
      }
      catch {
        return json({ error: 'Invalid host URL.' }, 400)
      }
      if (!code)
        return json({ error: 'Missing connect code.' }, 400)

      try {
        const res = await fetcher(`${host}/api/cli/connect/${encodeURIComponent(code)}`, {
          headers: { Accept: 'application/json' },
        })
        const body = await res.json().catch(() => null) as any
        if (res.status === 200 && body?.readKey && body?.project?.id) {
          const saved = profiles.saveProfile({
            url: host,
            readKey: String(body.readKey),
            project: String(body.project.id),
            name: body.project?.name ? String(body.project.name) : String(body.project.id),
          })
          return json({ status: 'approved', project: saved.project, activeProfileId: saved.id })
        }
        if (res.status === 202 || body?.status === 'pending')
          return json({ status: 'pending' })
        return json({ status: 'expired', error: body?.error || 'Connection request expired.' })
      }
      catch (err) {
        return json({ status: 'error', error: err instanceof Error ? err.message : 'Network error.' }, 502)
      }
    }

    if (request.method === 'GET' && url.pathname === '/__desktop/overview') {
      const conn = profiles.activeProfile()
      const list = profiles.summaries()
      if (!conn || !conn.project)
        return json({ connected: false, activeProfileId: null, profiles: list.profiles })

      try {
        const [usageRes, issuesRes] = await Promise.all([
          apiGet(conn.url, '/api/v1/usage', conn.readKey),
          apiGet(conn.url, `/api/projects/${encodeURIComponent(conn.project)}/issues`, conn.readKey),
        ])

        if (usageRes.status === 401 || issuesRes.status === 401)
          return json({ connected: true, authError: true, activeProfileId: conn.id, profiles: list.profiles, error: 'BugHQ read key is invalid or expired.' }, 401)

        const usage = Array.isArray(usageRes.body) ? usageRes.body : (usageRes.body?.meters ?? [])
        const rawIssues = Array.isArray(issuesRes.body?.issues) ? issuesRes.body.issues : []
        const issues = rawIssues.map((row: Record<string, unknown>) => normalizeIssue(row))
        const aggregates = buildAggregates(issues)

        return json({
          connected: true,
          url: conn.url,
          project: conn.project,
          projectName: conn.name,
          keyHint: maskKey(conn.readKey),
          activeProfileId: conn.id,
          profiles: list.profiles,
          fetchedAt: new Date().toISOString(),
          usage,
          issues,
          ...aggregates,
        })
      }
      catch (err) {
        return json({
          connected: true,
          activeProfileId: conn.id,
          profiles: list.profiles,
          error: err instanceof Error ? err.message : 'Could not fetch BugHQ issues.',
        }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/issues/status') {
      const conn = profiles.activeProfile()
      if (!conn || !conn.project)
        return json({ error: 'Not connected.' }, 401)
      const payload = await request.json().catch(() => null) as { ids?: string[], status?: string } | null
      const ids = Array.isArray(payload?.ids) ? payload.ids.map(String).filter(Boolean) : []
      const status = String(payload?.status ?? 'resolved')
      if (ids.length === 0)
        return json({ error: 'No issue ids provided.' }, 400)
      try {
        const res = await fetcher(`${conn.url}/api/projects/${encodeURIComponent(conn.project)}/issues/status`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${conn.readKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ ids, status }),
        })
        const body = await res.json().catch(() => null) as any
        if (!res.ok) {
          const message = res.status === 401
            ? 'Read-only key cannot change status. Open the project in Web or use an API token with issues:triage.'
            : (body?.error || `Could not update issues (HTTP ${res.status}).`)
          return json({ error: message }, res.status || 502)
        }
        return json({ ok: true, status, updated: Number(body?.updated ?? ids.length) })
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Could not update issues.' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname.startsWith('/__desktop/issues/') && url.pathname.endsWith('/status')) {
      const conn = profiles.activeProfile()
      if (!conn || !conn.project)
        return json({ error: 'Not connected.' }, 401)
      const inner = url.pathname.slice('/__desktop/issues/'.length, -'/status'.length)
      const issueId = decodeURIComponent(inner)
      if (!issueId)
        return json({ error: 'Missing issue id.' }, 400)
      const payload = await request.json().catch(() => null) as { status?: string, snooze?: string | null } | null
      const status = String(payload?.status ?? 'resolved')
      const bodyPayload = payload && 'snooze' in payload ? { snooze: payload.snooze } : { status }
      try {
        const res = await fetcher(`${conn.url}/api/projects/${encodeURIComponent(conn.project)}/issues/${encodeURIComponent(issueId)}/status`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${conn.readKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(bodyPayload),
        })
        const body = await res.json().catch(() => null) as any
        if (!res.ok) {
          const message = res.status === 401
            ? 'Read-only key cannot change status. Open the issue in Web or use an API token with issues:triage.'
            : (body?.error || `Could not update status (HTTP ${res.status}).`)
          return json({ error: message }, res.status || 502)
        }
        return json({ ok: true, status, snoozed_until: body?.snoozed_until ?? null, issue: body?.issue ?? { id: issueId, status } })
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Could not update issue status.' }, 502)
      }
    }

    if (request.method === 'GET' && url.pathname.startsWith('/__desktop/issues/')) {
      const conn = profiles.activeProfile()
      if (!conn)
        return json({ error: 'Not connected.' }, 401)
      const issueId = decodeURIComponent(url.pathname.slice('/__desktop/issues/'.length))
      if (!issueId)
        return json({ error: 'Missing issue id.' }, 400)

      try {
        const res = await apiGet(conn.url, `/api/issues/${encodeURIComponent(issueId)}`, conn.readKey)
        if (!res.ok)
          return json({ error: res.body?.error || `Could not load issue (HTTP ${res.status}).` }, res.status || 502)
        return json({
          issue: res.body?.issue ? normalizeIssue(res.body.issue) : null,
          events: Array.isArray(res.body?.events) ? res.body.events : [],
        })
      }
      catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Could not load issue details.' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/source/snippet') {
      const payload = await request.json().catch(() => null) as { file?: string, line?: number, localPath?: string, contextLines?: number } | null
      const file = String(payload?.file ?? '').trim()
      if (!file)
        return json({ error: 'file is required.' }, 400)
      const snippet = await readLocalSourceSnippetAsync({
        file,
        line: Number(payload?.line ?? 1) || 1,
        localPath: payload?.localPath,
        contextLines: payload?.contextLines,
        allowedRoots: defaultScanRoots(),
      })
      if (!snippet)
        return json({ found: false }, 404)
      return json({ found: true, snippet })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/editor/open') {
      const payload = await request.json().catch(() => null) as {
        editor?: PreferredEditor
        file?: string
        line?: number | string | null
        col?: number | string | null
        localPath?: string
      } | null
      const file = String(payload?.file ?? '').trim()
      if (!file)
        return json({ error: 'file is required.' }, 400)
      const result = openLocalSourceInEditor({
        editor: payload?.editor,
        file,
        line: payload?.line,
        col: payload?.col,
        localPath: payload?.localPath,
        allowedRoots: defaultScanRoots(),
      })
      return json(result, result.ok ? 200 : 404)
    }

    return json({ error: 'not_found' }, 404)
  }

  return { handle, applyDeepLink, profiles }
}

let agent: ReturnType<typeof createBugHqDesktopAgent> | undefined

export default {
  async start({ dataDir, launch }) {
    agent = createBugHqDesktopAgent({ dataDir })
    agent.applyDeepLink(launch?.url)
  },

  async secondInstance({ url }) {
    agent?.applyDeepLink(url)
  },

  async fetch(request) {
    return agent ? agent.handle(request) : undefined
  },

  async stop() {
    agent = undefined
  },
} satisfies WebviewAgentModule
