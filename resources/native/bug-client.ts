import {
  deleteLocalProject,
  fetchLocalDiscoverySnapshot,
  notifyOtherWindows,
  openNativeSettingsWindow,
  postSaveLocalProject,
  postSelectLocalProject,
  readCraftStorage,
  saveDesktopDiscoverySettings,
  writeCraftStorage,
} from './desktop-sync'
import type { LocalDiscoverySnapshot } from './desktop-sync'

export interface BugProfile {
  id: string
  name: string
  url: string
  project: string
  readKey: string
  source?: 'saved' | 'stacks' | 'env'
  localPath?: string
  envFile?: string
  createdAt: string
}

export interface BugIssue {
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

export interface BugIssueEvent {
  id: string
  timestamp: string
  environment: string
  release: string
  stackTrace: string
  message: string
}

export interface BugUsageMeter {
  label: string
  used: number
  limit: number | null
}

export interface BugConnectSession {
  host: string
  code: string
  approveUrl: string
}

export const DEFAULT_BUG_URL = 'https://bughq.org'
const STORAGE_KEY = 'bughq.native.profiles.v1'

interface StoredProfiles {
  activeId: string
  profiles: BugProfile[]
}

function craftHandle(): any {
  return (globalThis as Record<string, any>).craft ?? null
}

function readRawStorage(key: string): string | null {
  return readCraftStorage(key)
}

function writeRawStorage(key: string, value: string): void {
  writeCraftStorage(key, value)
}

export function normalizeBugHost(raw: string | undefined | null): string {
  const trimmed = String(raw ?? '').trim() || DEFAULT_BUG_URL
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const parsed = new URL(withProto)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    throw new Error('URL must start with https:// or http://')
  return parsed.origin
}

export function maskBugKey(key: string): string {
  const k = key.trim()
  if (k.length <= 12)
    return k ? `${k.slice(0, 4)}...` : ''
  return `${k.slice(0, 10)}...${k.slice(-4)}`
}

export function loadProfiles(): StoredProfiles {
  const raw = readRawStorage(STORAGE_KEY)
  if (!raw)
    return { activeId: '', profiles: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredProfiles>
    const profiles = Array.isArray(parsed.profiles) ? parsed.profiles.filter(p => p && p.id && p.url && p.readKey) : []
    const activeId = parsed.activeId && profiles.some(p => p.id === parsed.activeId)
      ? parsed.activeId
      : (profiles[0]?.id ?? '')
    return { activeId, profiles }
  }
  catch {
    return { activeId: '', profiles: [] }
  }
}

export function saveProfiles(store: StoredProfiles): void {
  writeRawStorage(STORAGE_KEY, JSON.stringify(store))
}

export function activeProfile(): BugProfile | null {
  const store = loadProfiles()
  return store.profiles.find(p => p.id === store.activeId) ?? store.profiles[0] ?? null
}

export function upsertProfile(input: { url: string, project: string, readKey: string, name?: string }): BugProfile {
  const url = normalizeBugHost(input.url)
  const project = input.project.trim()
  const readKey = input.readKey.trim()
  const name = (input.name ?? '').trim() || project || new URL(url).hostname
  const store = loadProfiles()
  const existing = store.profiles.find(p => p.url === url && p.project === project)
  if (existing) {
    existing.readKey = readKey
    existing.name = name
    existing.source = 'saved'
    store.activeId = existing.id
    saveProfiles(store)
    void postSaveLocalProject({ url, project, readKey, name })
    notifyOtherWindows({ type: 'hq:sync', reason: 'saved' })
    return existing
  }
  const created: BugProfile = {
    id: `bug-${Date.now().toString(36)}`,
    name,
    url,
    project,
    readKey,
    source: 'saved',
    createdAt: new Date().toISOString(),
  }
  store.profiles.push(created)
  store.activeId = created.id
  saveProfiles(store)
  void postSaveLocalProject({ url, project, readKey, name })
  notifyOtherWindows({ type: 'hq:sync', reason: 'saved' })
  return created
}

export function selectProfile(id: string): BugProfile | null {
  const store = loadProfiles()
  const target = store.profiles.find(p => p.id === id)
  if (!target)
    return null
  store.activeId = target.id
  saveProfiles(store)
  void postSelectLocalProject(target.id)
  notifyOtherWindows({ type: 'hq:sync', reason: 'selected' })
  return target
}

export function removeProfile(id?: string): void {
  const store = loadProfiles()
  const targetId = id || store.activeId
  store.profiles = store.profiles.filter(p => p.id !== targetId)
  store.activeId = store.profiles[0]?.id ?? ''
  saveProfiles(store)
  if (targetId)
    void deleteLocalProject(targetId)
  notifyOtherWindows({ type: 'hq:sync', reason: 'removed' })
}

function mergeDiscoveredProfiles(snapshot: LocalDiscoverySnapshot): StoredProfiles {
  const existing = loadProfiles()
  const manualOnly = existing.profiles.filter(p => !p.source || p.source === 'saved')
  const merged: BugProfile[] = []
  const seen = new Set<string>()

  for (const raw of snapshot.profiles) {
    if (!raw.url || !raw.readKey || !raw.project)
      continue
    const key = `${raw.url}|${raw.project}`
    if (seen.has(key))
      continue
    seen.add(key)
    merged.push({
      id: raw.id,
      name: raw.name,
      url: raw.url,
      project: raw.project,
      readKey: raw.readKey,
      source: raw.source ?? 'env',
      localPath: raw.localPath,
      envFile: raw.envFile,
      createdAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    })
  }
  for (const p of manualOnly) {
    const key = `${p.url}|${p.project}`
    if (seen.has(key))
      continue
    seen.add(key)
    merged.push({ ...p, source: 'saved' })
  }

  const preferredId = existing.activeId && merged.some(p => p.id === existing.activeId)
    ? existing.activeId
    : (snapshot.activeProfileId && merged.some(p => p.id === snapshot.activeProfileId)
        ? snapshot.activeProfileId
        : (merged[0]?.id ?? ''))

  const next: StoredProfiles = { activeId: preferredId, profiles: merged }
  saveProfiles(next)
  return next
}

export async function syncLocalBugProjects(forceRescan = false): Promise<{
  store: StoredProfiles
  snapshot: LocalDiscoverySnapshot
}> {
  const snapshot = await fetchLocalDiscoverySnapshot(forceRescan)
  if (!snapshot.agentAvailable)
    return { store: loadProfiles(), snapshot }
  const store = mergeDiscoveredProfiles(snapshot)
  return { store, snapshot }
}

export async function updateBugDiscoverySettings(input: {
  autoScan?: boolean
  scanRoots?: string[]
  refreshIntervalSec?: number
  resetRoots?: boolean
}): Promise<{ store: StoredProfiles, snapshot: LocalDiscoverySnapshot }> {
  const snapshot = await saveDesktopDiscoverySettings(input)
  const store = snapshot.agentAvailable ? mergeDiscoveredProfiles(snapshot) : loadProfiles()
  notifyOtherWindows({ type: 'hq:sync', reason: 'settings' })
  return { store, snapshot }
}

export function openBugSettings(pane?: string): boolean {
  return openNativeSettingsWindow('BugHQ', pane)
}

export function triggerHaptic(kind: 'selection' | 'success' | 'error' = 'selection'): void {
  try {
    const haptics = craftHandle()?.haptics
    if (!haptics)
      return
    if (kind === 'selection' && haptics.selection)
      haptics.selection()
    else if (kind === 'success' && haptics.notification)
      haptics.notification('success')
    else if (kind === 'error' && haptics.notification)
      haptics.notification('error')
  }
  catch {}
}

export function openExternalUrl(url: string): void {
  try {
    const craft = craftHandle()
    if (craft?.browser?.open) {
      craft.browser.open(url)
      return
    }
    if (craft?.shell?.openExternal) {
      craft.shell.openExternal(url)
      return
    }
    if (typeof window !== 'undefined' && window.open)
      window.open(url, '_blank')
  }
  catch {}
}

export function readEventText(e: unknown): string {
  if (typeof e === 'string')
    return e
  const obj = e as { value?: string, text?: string, target?: { value?: string } } | null
  return String(obj?.value ?? obj?.text ?? obj?.target?.value ?? '')
}

async function apiGet(host: string, path: string, readKey: string, fetcher: typeof fetch = globalThis.fetch): Promise<{ ok: boolean, status: number, body: any }> {
  const res = await fetcher(`${host}${path}`, {
    headers: {
      Authorization: `Bearer ${readKey}`,
      Accept: 'application/json',
    },
  })
  const body = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, body }
}

async function apiPost(host: string, path: string, readKey: string, payload: Record<string, unknown>, fetcher: typeof fetch = globalThis.fetch): Promise<{ ok: boolean, status: number, body: any }> {
  const res = await fetcher(`${host}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${readKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  })
  const body = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, body }
}

export function normalizeIssue(raw: Record<string, unknown>): BugIssue {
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

function extractStackTrace(raw: Record<string, unknown>): string {
  if (typeof raw.stack_trace === 'string' && raw.stack_trace.trim())
    return raw.stack_trace.trim()
  if (typeof raw.stack === 'string' && raw.stack.trim())
    return raw.stack.trim()
  if (raw.payload) {
    try {
      const p = typeof raw.payload === 'string' ? JSON.parse(raw.payload) : raw.payload as Record<string, any>
      if (typeof p?.stack === 'string' && p.stack.trim())
        return p.stack.trim()
      if (Array.isArray(p?.frames) && p.frames.length > 0) {
        return p.frames
          .map((f: any) => `at ${f.function || '<anonymous>'} (${f.filename || 'unknown'}:${f.lineno || 0})`)
          .join('\n')
      }
    }
    catch {}
  }
  return ''
}

export function normalizeIssueEvent(raw: Record<string, unknown>): BugIssueEvent {
  return {
    id: String(raw.id ?? ''),
    timestamp: String(raw.timestamp ?? raw.created_at ?? ''),
    environment: String(raw.environment ?? 'production'),
    release: String(raw.release ?? ''),
    stackTrace: extractStackTrace(raw),
    message: String(raw.message ?? raw.title ?? ''),
  }
}

export function parseUsageMeters(payload: any): BugUsageMeter[] {
  if (!payload)
    return []
  const list = Array.isArray(payload.meters) ? payload.meters : (Array.isArray(payload.usage) ? payload.usage : null)
  if (list) {
    return list.map((m: any) => ({
      label: String(m.label ?? m.name ?? m.key ?? 'Meter'),
      used: Number(m.used ?? m.current ?? 0) || 0,
      limit: m.limit != null ? Number(m.limit) : null,
    }))
  }
  return []
}

export async function verifyAndSaveKey(
  urlInput: string,
  project: string,
  readKey: string,
  name?: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ profile: BugProfile, issues: BugIssue[] }> {
  const host = normalizeBugHost(urlInput)
  const proj = project.trim()
  const key = readKey.trim()
  if (!proj)
    throw new Error('Project slug is required.')
  if (!key)
    throw new Error('BugHQ read key is required.')
  const check = await apiGet(host, `/api/projects/${encodeURIComponent(proj)}/issues`, key, fetcher)
  if (!check.ok) {
    if (check.status === 401)
      throw new Error('BugHQ rejected that read key.')
    throw new Error(check.body?.error || `Could not reach BugHQ (HTTP ${check.status}).`)
  }
  const rawList = Array.isArray(check.body) ? check.body : (Array.isArray(check.body?.issues) ? check.body.issues : [])
  const issues = rawList.map((item: any) => normalizeIssue(item))
  const profile = upsertProfile({ url: host, project: proj, readKey: key, name })
  return { profile, issues }
}

export async function startBrowserConnect(
  urlInput: string,
  appLabel = 'BugHQ Native',
  fetcher: typeof fetch = globalThis.fetch,
): Promise<BugConnectSession> {
  const host = normalizeBugHost(urlInput)
  const res = await fetcher(`${host}/api/cli/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ app: appLabel }),
  })
  const body = await res.json().catch(() => null) as any
  if (!res.ok || !body?.code)
    throw new Error(body?.error || `Connect request failed (HTTP ${res.status}).`)
  const code = String(body.code)
  return { host, code, approveUrl: String(body.approveUrl || `${host}/connect/${code}`) }
}

export async function pollBrowserConnect(
  session: BugConnectSession,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ status: 'pending' | 'approved' | 'expired', profile?: BugProfile }> {
  const res = await fetcher(`${session.host}/api/cli/connect/${encodeURIComponent(session.code)}`, {
    headers: { Accept: 'application/json' },
  })
  const body = await res.json().catch(() => null) as any
  if (!res.ok)
    return { status: res.status === 404 || res.status === 410 ? 'expired' : 'pending' }
  const readKey = String(body?.readKey || body?.read_key || body?.token || '').trim()
  if (readKey) {
    const project = String(body?.project || body?.projectSlug || 'default')
    const profile = upsertProfile({
      url: session.host,
      project,
      readKey,
      name: body?.projectName || body?.teamName || project,
    })
    return { status: 'approved', profile }
  }
  return { status: body?.status === 'expired' ? 'expired' : 'pending' }
}

export async function fetchBugDashboard(
  profile: BugProfile,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ issues: BugIssue[], usage: BugUsageMeter[], counts: { total: number, unresolved: number, resolved: number, ignored: number, events: number }, fetchedAt: string }> {
  const [issuesRes, usageRes] = await Promise.all([
    apiGet(profile.url, `/api/projects/${encodeURIComponent(profile.project)}/issues`, profile.readKey, fetcher),
    apiGet(profile.url, '/api/v1/usage', profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
  ])
  if (!issuesRes.ok)
    throw new Error(issuesRes.body?.error || `BugHQ returned HTTP ${issuesRes.status}.`)
  const rawList = Array.isArray(issuesRes.body) ? issuesRes.body : (Array.isArray(issuesRes.body?.issues) ? issuesRes.body.issues : [])
  const issues: BugIssue[] = rawList.map((item: any) => normalizeIssue(item))
  const unresolved = issues.filter(i => i.status !== 'resolved' && i.status !== 'ignored').length
  const resolved = issues.filter(i => i.status === 'resolved').length
  const ignored = issues.filter(i => i.status === 'ignored').length
  const events = issues.reduce((acc, i) => acc + i.count, 0)
  return {
    issues,
    usage: usageRes.ok ? parseUsageMeters(usageRes.body) : [],
    counts: { total: issues.length, unresolved, resolved, ignored, events },
    fetchedAt: new Date().toLocaleTimeString(),
  }
}

export async function fetchIssueDetail(
  profile: BugProfile,
  issueId: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ issue: BugIssue | null, events: BugIssueEvent[] }> {
  const res = await apiGet(profile.url, `/api/issues/${encodeURIComponent(issueId)}`, profile.readKey, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Could not load issue details (HTTP ${res.status}).`)
  const issue = res.body?.issue ? normalizeIssue(res.body.issue) : null
  const rawEvents = Array.isArray(res.body?.events) ? res.body.events : []
  return {
    issue,
    events: rawEvents.map((ev: any) => normalizeIssueEvent(ev)),
  }
}

export async function updateIssueStatus(
  profile: BugProfile,
  issueId: string,
  status: 'resolved' | 'unresolved' | 'ignored',
  fetcher: typeof fetch = globalThis.fetch,
): Promise<boolean> {
  const res = await apiPost(
    profile.url,
    `/api/projects/${encodeURIComponent(profile.project)}/issues/${encodeURIComponent(issueId)}/status`,
    profile.readKey,
    { status },
    fetcher,
  )
  if (!res.ok)
    throw new Error(res.body?.error || `Could not update issue status (HTTP ${res.status}).`)
  return true
}

export function computeHealthScore(unresolved: number, total: number): number {
  if (total <= 0)
    return 100
  if (unresolved <= 0)
    return 100
  return Math.max(12, Math.round(100 - Math.min(88, unresolved * 9)))
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso)
    return 'just now'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts))
    return iso
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (sec < 60)
    return `${sec}s ago`
  const min = Math.round(sec / 60)
  if (min < 60)
    return `${min}m ago`
  const hr = Math.round(min / 60)
  if (hr < 24)
    return `${hr}h ago`
  return `${Math.round(hr / 24)}d ago`
}

export function formatCount(n: number): string {
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)
    return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}
