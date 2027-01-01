import type { LocalDiscoverySnapshot } from './desktop-sync'
import {
  ANTIGRAVITY_MODEL_OPTIONS,
  buildAiCliCommand,
  buildAiConsensusApplyPrompt,
  buildAiConsensusHandoffPrompt,
  buildAiFixPrompt,
  buildAiReviewPrompt,
  buildCurlReplayCommand,
  buildEditorFileUrl,
  buildIssuesDigestMarkdown,
  buildMarkdownBugReport,
  CLAUDE_MODEL_OPTIONS,
  CODEX_MODEL_OPTIONS,
  collapseRepeatedStackFrames,
  computeHealthScore,
  computeIssueBurnRate,
  DEFAULT_ANTIGRAVITY_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_CODEX_MODEL,
  detectIssueVelocity,
  EDITOR_OPTIONS,
  extractEnvironmentBreakdown,
  extractEventContext,
  extractReleaseBreakdown,
  extractTopCrashingFiles,
  formatAiCliName,
  formatAiProviderDisplayName,
  formatAntigravityModelShort,
  formatClaudeModelShort,
  formatCodeSnippetCopyText,
  formatCodexModelShort,
  formatCount,
  formatEditorName,
  formatRelativeTime,
  isAntigravityNeonModel,
  isClaudeModel,
  isCodexModel,
  isPreferredEditor,
  parseStackTrace,
  resolveLocalFramePath,
  severityTone,
  sortIssues,
  statusTone,
  topAppFrame,
} from '../functions/bughq-issues'
import type { AiCliTool, AntigravityNeonModel, ClaudeModel, CodexModel, CrashingFileHotspot, IssueSortMode, IssueVelocityBadge, PreferredEditor } from '../functions/bughq-issues'
import { matchesIssueSearchQuery, normalizeSparklineBuckets, parseIssueSearchQuery } from '../functions/bughq-search'
import type { IssueSparkline, ParsedIssueSearch } from '../functions/bughq-search'
import {
  deleteLocalProject,
  fetchLocalDiscoverySnapshot,
  isLocalDesktopAgentAvailable,
  notifyOtherWindows,
  openNativeSettingsWindow,
  preloadNativeSettingsWindow,
  postOverrideLocalProject,
  postSaveLocalProject,
  postSelectLocalProject,
  readCraftStorage,
  saveDesktopDiscoverySettings,
  writeCraftStorage,
} from './desktop-sync'
import type { HighlightedCodeLine, HighlightedDiffLine, HighlightLanguage } from '../functions/bughq-highlight'

export interface LocalSourceBlame {
  hash: string
  shortHash: string
  author: string
  summary: string
  relativeTime: string
}

export interface LocalSourceGitContext {
  branch: string
  dirty: boolean
}

export interface LocalSourceSnippetResult {
  resolvedPath: string
  displayPath: string
  language: HighlightLanguage
  line: number
  startLine: number
  lines: HighlightedCodeLine[]
  blame?: LocalSourceBlame | null
  git?: LocalSourceGitContext | null
  recentCommits?: LocalSourceBlame[]
}

export interface LocalCommitDiffResult {
  hash: string
  shortHash: string
  author: string
  summary: string
  relativeTime: string
  displayPath: string
  lines: HighlightedDiffLine[]
}

export type AiProviderMode = 'cli' | 'api' | 'app' | 'none'

export interface LocalDesktopCapabilities {
  editors: PreferredEditor[]
  aiClis: AiCliTool[]
  antigravityApp?: boolean
  geminiCli?: boolean
  geminiApiConfigured?: boolean
  providerModes?: Record<AiCliTool, AiProviderMode>
  terminal: 'ghostty' | 'warp' | 'iterm' | 'terminal'
  homeDir?: string
  tzOffsetMinutes?: number
}

export interface AiCouncilTurn {
  id: string
  round: number
  provider: AiCliTool | 'user'
  providerLabel: string
  model: string
  role: 'proposal' | 'review' | 'rebuttal' | 'consensus' | 'user'
  status: 'pending' | 'running' | 'done' | 'needs_input' | 'error'
  verdict: 'approve' | 'revise' | 'concern' | 'ready' | null
  summary: string
  content: string
  durationMs: number
  error?: string
  prompt?: string
  createdAt: string
}

export interface AiCouncilSession {
  id: string
  issueId: string
  issueTitle: string
  cwd: string
  proposer: AiCliTool
  reviewers: AiCliTool[]
  participants: AiCliTool[]
  models: Record<AiCliTool, string>
  providerModes: Record<AiCliTool, AiProviderMode>
  status: 'running' | 'waiting_for_member' | 'consensus' | 'cancelled' | 'error'
  currentRound: number
  maxRounds: number
  statusText: string
  turns: AiCouncilTurn[]
  consensusSummary: string
  startedAt: string
  updatedAt: string
}

export interface ProjectIngestRules {
  filter_bots: boolean
  filter_extensions: boolean
  filter_localhost: boolean
  filter_legacy_browsers: boolean
  pii_scrubbing: boolean
  spike_limit_per_min: number
  sample_rate: number
}

export {
  ANTIGRAVITY_MODEL_OPTIONS,
  buildAiCliCommand,
  buildAiConsensusApplyPrompt,
  buildAiConsensusHandoffPrompt,
  buildAiFixPrompt,
  buildAiReviewPrompt,
  buildCurlReplayCommand,
  buildEditorFileUrl,
  buildIssuesDigestMarkdown,
  buildMarkdownBugReport,
  CLAUDE_MODEL_OPTIONS,
  CODEX_MODEL_OPTIONS,
  collapseRepeatedStackFrames,
  computeHealthScore,
  computeIssueBurnRate,
  DEFAULT_ANTIGRAVITY_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_CODEX_MODEL,
  detectIssueVelocity,
  EDITOR_OPTIONS,
  extractEnvironmentBreakdown,
  extractEventContext,
  extractReleaseBreakdown,
  extractTopCrashingFiles,
  formatAiCliName,
  formatAiProviderDisplayName,
  formatAntigravityModelShort,
  formatClaudeModelShort,
  formatCodeSnippetCopyText,
  formatCodexModelShort,
  formatCount,
  formatEditorName,
  formatRelativeTime,
  isAntigravityNeonModel,
  isClaudeModel,
  isCodexModel,
  isPreferredEditor,
  matchesIssueSearchQuery,
  normalizeSparklineBuckets,
  parseIssueSearchQuery,
  parseStackTrace,
  resolveLocalFramePath,
  severityTone,
  sortIssues,
  statusTone,
  topAppFrame,
}
export type { AiCliTool, AntigravityNeonModel, ClaudeModel, CodexModel, CrashingFileHotspot, IssueSortMode, IssueSparkline, IssueVelocityBadge, ParsedIssueSearch, PreferredEditor }

export interface BugProfile {
  id: string
  name: string
  url: string
  project: string
  readKey: string
  triageToken?: string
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
  snoozedUntil?: string | null
  usersAffected?: number
  assigneeEmail?: string | null
  priority?: 'low' | 'medium' | 'high' | 'critical'
  resolvedInRelease?: string | null
  substatus?: string | null
  sparkline?: number[]
}

export interface BugIssueComment {
  id: string
  authorEmail: string
  body: string
  createdAt: string
}

export interface BugObservabilitySnapshot {
  performance: {
    count: number
    p50Ms: number
    p75Ms: number
    p95Ms: number
    p99Ms: number
    apdex: number
    errorRatePct: number
    webVitals: { lcpP75: number | null, inpP75: number | null, clsP75: number | null, ttfbP75: number | null }
  } | null
  transactions: Array<{ id: string, trace_id: string, name: string, op: string, duration_ms: number, status: string }>
  nPlusOne: Array<{ query: string, count: number, totalDurationMs: number }>
  cronMonitors: Array<{ id: string, slug: string, name: string, schedule: string, computed_status?: string, status: string, last_checkin_at?: string | null }>
  uptimeMonitors: Array<{ id: string, name: string, url: string, status: string, last_latency_ms?: number | null }>
  replays: Array<{ id: string, session_id: string, url?: string | null, duration_ms: number, error_count: number, rage_clicks: number, dead_clicks: number }>
  feedback: Array<{ id: string, name?: string | null, email?: string | null, message: string, created_at: string }>
}

export interface BugIssueEvent {
  id: string
  timestamp: string
  environment: string
  release: string
  stackTrace: string
  message: string
  url?: string
  browser?: string
  os?: string
  framework?: string
  metadata?: unknown
  userContext?: unknown
}

export interface BugAutofixState {
  available: boolean
  enabled?: boolean
  canRun?: boolean
  repository?: string | null
  provider?: string
  reason?: string
  run?: {
    id?: string
    status?: string
    root_cause?: string | null
    pr_url?: string | null
    branch_name?: string | null
    error?: string | null
  } | null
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
const EDITOR_KEY = 'bughq.native.preferredEditor.v1'
const CUSTOM_EDITOR_CMD_KEY = 'bughq.native.customEditorCommand.v1'
const AGY_MODEL_KEY = 'bughq.native.antigravityModel.v1'
const CLAUDE_MODEL_KEY = 'bughq.native.claudeModel.v1'
const CODEX_MODEL_KEY = 'bughq.native.codexModel.v1'
const AI_PROVIDER_KEY = 'bughq.native.primaryAiProvider.v1'
const AI_REVIEWER_KEY = 'bughq.native.reviewAiProvider.v1'

const editorListeners = new Set<(editor: PreferredEditor) => void>()
const agyModelListeners = new Set<(model: AntigravityNeonModel) => void>()
const claudeModelListeners = new Set<(model: ClaudeModel) => void>()
const codexModelListeners = new Set<(model: CodexModel) => void>()
const aiProviderListeners = new Set<(pair: { primary: AiCliTool, reviewer: AiCliTool }) => void>()

export function getClaudeModel(): ClaudeModel {
  const raw = readCraftStorage(CLAUDE_MODEL_KEY)
  return isClaudeModel(raw) ? raw : DEFAULT_CLAUDE_MODEL
}

export function setClaudeModel(model: ClaudeModel): void {
  writeCraftStorage(CLAUDE_MODEL_KEY, model)
  for (const l of claudeModelListeners) {
    try { l(model) } catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'ai-model', provider: 'claude', model })
}

export function onClaudeModelChange(listener: (model: ClaudeModel) => void): () => void {
  claudeModelListeners.add(listener)
  return () => claudeModelListeners.delete(listener)
}

export function notifyClaudeModelSync(model?: ClaudeModel): void {
  const resolved = model && isClaudeModel(model) ? model : getClaudeModel()
  for (const l of claudeModelListeners) {
    try { l(resolved) } catch {}
  }
}

export function getCodexModel(): CodexModel {
  const raw = readCraftStorage(CODEX_MODEL_KEY)
  return isCodexModel(raw) ? raw : DEFAULT_CODEX_MODEL
}

export function setCodexModel(model: CodexModel): void {
  writeCraftStorage(CODEX_MODEL_KEY, model)
  for (const l of codexModelListeners) {
    try { l(model) } catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'ai-model', provider: 'codex', model })
}

export function onCodexModelChange(listener: (model: CodexModel) => void): () => void {
  codexModelListeners.add(listener)
  return () => codexModelListeners.delete(listener)
}

export function notifyCodexModelSync(model?: CodexModel): void {
  const resolved = model && isCodexModel(model) ? model : getCodexModel()
  for (const l of codexModelListeners) {
    try { l(resolved) } catch {}
  }
}

export function getAiModelForProvider(tool: AiCliTool): string {
  if (tool === 'claude')
    return getClaudeModel()
  if (tool === 'codex')
    return getCodexModel()
  return getAntigravityModel()
}

function isAiCliTool(value: unknown): value is AiCliTool {
  return value === 'agy' || value === 'claude' || value === 'codex'
}

export function getPrimaryAiProvider(): AiCliTool {
  const raw = readCraftStorage(AI_PROVIDER_KEY)
  return isAiCliTool(raw) ? raw : 'agy'
}

export function getReviewAiProvider(): AiCliTool {
  const raw = readCraftStorage(AI_REVIEWER_KEY)
  const primary = getPrimaryAiProvider()
  if (isAiCliTool(raw) && raw !== primary)
    return raw
  if (primary === 'claude')
    return 'codex'
  if (primary === 'codex')
    return 'claude'
  return 'claude'
}

export function setPrimaryAiProvider(tool: AiCliTool): void {
  writeCraftStorage(AI_PROVIDER_KEY, tool)
  const reviewer = getReviewAiProvider()
  for (const l of aiProviderListeners) {
    try { l({ primary: tool, reviewer }) } catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'ai-provider', primary: tool, reviewer })
}

export function setReviewAiProvider(tool: AiCliTool): void {
  writeCraftStorage(AI_REVIEWER_KEY, tool)
  const primary = getPrimaryAiProvider()
  for (const l of aiProviderListeners) {
    try { l({ primary, reviewer: tool }) } catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'ai-provider', primary, reviewer: tool })
}

export function onAiProviderChange(listener: (pair: { primary: AiCliTool, reviewer: AiCliTool }) => void): () => void {
  aiProviderListeners.add(listener)
  return () => aiProviderListeners.delete(listener)
}

export function notifyAiProviderSync(): void {
  const pair = { primary: getPrimaryAiProvider(), reviewer: getReviewAiProvider() }
  for (const l of aiProviderListeners) {
    try { l(pair) } catch {}
  }
}
let detectedDefaultEditor: PreferredEditor | null = null
let detectedHomeDir = ''
let detectedTzOffsetMinutes: number | null = null

export function abbreviateLocalPath(raw: string | null | undefined): string {
  const text = String(raw || '').trim()
  if (!text)
    return ''
  if (detectedHomeDir && text.startsWith(`${detectedHomeDir}/`))
    return `~${text.slice(detectedHomeDir.length)}`
  const macMatch = text.match(/^\/Users\/[^/]+(\/.*)$/)
  if (macMatch)
    return `~${macMatch[1]}`
  return text
}

export function hasSavedPreferredEditor(): boolean {
  return isPreferredEditor(readCraftStorage(EDITOR_KEY))
}

export function getPreferredEditor(): PreferredEditor {
  const raw = readCraftStorage(EDITOR_KEY)
  if (isPreferredEditor(raw))
    return raw
  return detectedDefaultEditor ?? 'zed'
}

export function setPreferredEditor(editor: PreferredEditor): void {
  writeCraftStorage(EDITOR_KEY, editor)
  for (const listener of editorListeners) {
    try {
      listener(editor)
    }
    catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'editor', editor })
}

export function cyclePreferredEditor(installedEditors?: PreferredEditor[]): PreferredEditor {
  const base: PreferredEditor[] = installedEditors && installedEditors.length > 0
    ? [...new Set([...installedEditors, 'zed', 'antigravity', 'cursor', 'vscode'] as PreferredEditor[])]
    : ['zed', 'antigravity', 'cursor', 'vscode', 'windsurf', 'sublime', 'webstorm']
  const cur = getPreferredEditor()
  const idx = base.indexOf(cur)
  const next = base[(idx + 1) % base.length] ?? 'zed'
  setPreferredEditor(next)
  return next
}

export function getCustomEditorCommand(): string {
  return readCraftStorage(CUSTOM_EDITOR_CMD_KEY) || ''
}

export function setCustomEditorCommand(command: string): void {
  const trimmed = String(command || '').trim()
  writeCraftStorage(CUSTOM_EDITOR_CMD_KEY, trimmed)
  notifyOtherWindows({ type: 'hq:sync', reason: 'editor', editor: getPreferredEditor() })
}

export function getAntigravityModel(): AntigravityNeonModel {
  const raw = readCraftStorage(AGY_MODEL_KEY)
  return isAntigravityNeonModel(raw) ? raw : DEFAULT_ANTIGRAVITY_MODEL
}

export function setAntigravityModel(model: AntigravityNeonModel): void {
  writeCraftStorage(AGY_MODEL_KEY, model)
  for (const listener of agyModelListeners) {
    try {
      listener(model)
    }
    catch {}
  }
  notifyOtherWindows({ type: 'hq:sync', reason: 'ai-model', model })
}

export function cycleAntigravityModel(): AntigravityNeonModel {
  const order: AntigravityNeonModel[] = ['gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-neon-medium', 'gemini-4-neon-low']
  const cur = getAntigravityModel()
  const next = order[(order.indexOf(cur) + 1) % order.length] ?? DEFAULT_ANTIGRAVITY_MODEL
  setAntigravityModel(next)
  return next
}

export function onAntigravityModelChange(listener: (model: AntigravityNeonModel) => void): () => void {
  agyModelListeners.add(listener)
  return () => agyModelListeners.delete(listener)
}

export function notifyAntigravityModelSync(model?: AntigravityNeonModel): void {
  const current = isAntigravityNeonModel(model) ? model : getAntigravityModel()
  for (const listener of agyModelListeners) {
    try {
      listener(current)
    }
    catch {}
  }
}

export function onPreferredEditorChange(listener: (editor: PreferredEditor) => void): () => void {
  editorListeners.add(listener)
  return () => editorListeners.delete(listener)
}

export function notifyPreferredEditorSync(editor?: PreferredEditor): void {
  const current = isPreferredEditor(editor) ? editor : getPreferredEditor()
  for (const listener of editorListeners) {
    try {
      listener(current)
    }
    catch {}
  }
}

function canCallLocalDesktopEndpoints(): boolean {
  if (isLocalDesktopAgentAvailable())
    return true
  try {
    if (typeof location !== 'undefined' && /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(location.origin))
      return true
  }
  catch {}
  return false
}

const SNIPPET_CLIENT_CACHE_MAX = 48
const SNIPPET_CLIENT_TTL_MS = 45_000
const DIFF_CLIENT_CACHE_MAX = 24
const CAPS_CLIENT_TTL_MS = 60_000
const CAPS_STORAGE_KEY = 'bughq.native.capsCache.v1'
const CAPS_STORAGE_TTL_MS = 5 * 60_000
const OBS_CLIENT_TTL_MS = 20_000
const RULES_CLIENT_TTL_MS = 30_000
const DASH_CACHE_PREFIX = 'bughq.native.dashCache.v1.'
const DASH_CACHE_MAX_ISSUES = 120

const clientSnippetCache = new Map<string, { at: number, value: LocalSourceSnippetResult | null }>()
const clientSnippetInflight = new Map<string, Promise<LocalSourceSnippetResult | null>>()
const clientDiffCache = new Map<string, LocalCommitDiffResult | null>()
const clientDiffInflight = new Map<string, Promise<LocalCommitDiffResult | null>>()
let clientCapsCache: { at: number, value: LocalDesktopCapabilities } | null = null
let clientCapsInflight: Promise<LocalDesktopCapabilities | null> | null = null
const clientObsCache = new Map<string, { at: number, value: BugObservabilitySnapshot }>()
const clientObsInflight = new Map<string, Promise<BugObservabilitySnapshot>>()
const clientRulesCache = new Map<string, { at: number, value: ProjectIngestRules | null }>()
const clientRulesInflight = new Map<string, Promise<ProjectIngestRules | null>>()

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  if (map.has(key))
    map.delete(key)
  else if (map.size >= max) {
    const oldest = map.keys().next().value
    if (oldest !== undefined)
      map.delete(oldest)
  }
  map.set(key, value)
}

export function clearNativeClientCaches(): void {
  clientSnippetCache.clear()
  clientDiffCache.clear()
  clientObsCache.clear()
  clientRulesCache.clear()
  clientCapsCache = null
}

export interface CachedBugDashboard {
  issues: BugIssue[]
  usage: BugUsageMeter[]
  counts: { total: number, unresolved: number, resolved: number, ignored: number, snoozed: number, events: number }
  fetchedAt: string
  cachedAt: number
}

export function loadCachedDashboard(profileId: string | null | undefined): CachedBugDashboard | null {
  const id = String(profileId || '').trim()
  if (!id)
    return null
  const raw = readCraftStorage(`${DASH_CACHE_PREFIX}${id}`)
  if (!raw)
    return null
  try {
    const parsed = JSON.parse(raw) as Partial<CachedBugDashboard>
    if (!Array.isArray(parsed.issues))
      return null
    const issues = parsed.issues as BugIssue[]
    const usage = Array.isArray(parsed.usage) ? parsed.usage as BugUsageMeter[] : []
    const counts = parsed.counts && typeof parsed.counts.total === 'number'
      ? parsed.counts
      : summarizeIssueCounts(issues)
    return {
      issues,
      usage,
      counts,
      fetchedAt: String(parsed.fetchedAt || ''),
      cachedAt: Number(parsed.cachedAt) || 0,
    }
  }
  catch {
    return null
  }
}

export function saveCachedDashboard(
  profileId: string | null | undefined,
  data: {
    issues: BugIssue[]
    usage: BugUsageMeter[]
    counts: { total: number, unresolved: number, resolved: number, ignored: number, snoozed: number, events: number }
    fetchedAt: string
  },
): void {
  const id = String(profileId || '').trim()
  if (!id)
    return
  try {
    const payload: CachedBugDashboard = {
      issues: data.issues.slice(0, DASH_CACHE_MAX_ISSUES),
      usage: data.usage,
      counts: data.counts,
      fetchedAt: data.fetchedAt,
      cachedAt: Date.now(),
    }
    writeCraftStorage(`${DASH_CACHE_PREFIX}${id}`, JSON.stringify(payload))
  }
  catch {}
}

export function peekLocalSourceSnippet(
  filePath: string,
  line?: string | number | null,
  localPath?: string,
  contextLines = 5,
): { hit: boolean, value: LocalSourceSnippetResult | null } {
  if (!filePath)
    return { hit: true, value: null }
  const lineNum = Number(line) || 1
  const cacheKey = `${filePath}|${lineNum}|${localPath || ''}|${contextLines}`
  const cached = clientSnippetCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SNIPPET_CLIENT_TTL_MS) {
    setBoundedMap(clientSnippetCache, cacheKey, cached, SNIPPET_CLIENT_CACHE_MAX)
    return { hit: true, value: cached.value }
  }
  return { hit: false, value: null }
}

export async function fetchLocalSourceSnippet(
  filePath: string,
  line?: string | number | null,
  localPath?: string,
  contextLines = 5,
): Promise<LocalSourceSnippetResult | null> {
  if (!filePath || !canCallLocalDesktopEndpoints())
    return null
  const lineNum = Number(line) || 1
  const cacheKey = `${filePath}|${lineNum}|${localPath || ''}|${contextLines}`
  const cached = clientSnippetCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SNIPPET_CLIENT_TTL_MS) {
    setBoundedMap(clientSnippetCache, cacheKey, cached, SNIPPET_CLIENT_CACHE_MAX)
    return cached.value
  }
  const inflight = clientSnippetInflight.get(cacheKey)
  if (inflight)
    return inflight

  const promise = (async () => {
    try {
      const res = await fetch('/__desktop/source/snippet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          file: filePath,
          line: lineNum,
          localPath: localPath || undefined,
          contextLines,
        }),
      })
      if (!res.ok)
        return null
      const body = await res.json().catch(() => null) as { found?: boolean, snippet?: LocalSourceSnippetResult } | null
      const value = body?.found && body.snippet ? body.snippet : null
      setBoundedMap(clientSnippetCache, cacheKey, { at: Date.now(), value }, SNIPPET_CLIENT_CACHE_MAX)
      return value
    }
    catch {
      return null
    }
    finally {
      clientSnippetInflight.delete(cacheKey)
    }
  })()
  clientSnippetInflight.set(cacheKey, promise)
  return promise
}

export async function fetchLocalCommitDiff(
  filePath: string,
  hash: string,
  localPath?: string,
  maxLines = 70,
): Promise<LocalCommitDiffResult | null> {
  if (!filePath || !hash || !canCallLocalDesktopEndpoints())
    return null
  const cacheKey = `${filePath}|${hash}|${localPath || ''}|${maxLines}`
  if (clientDiffCache.has(cacheKey)) {
    const hit = clientDiffCache.get(cacheKey) ?? null
    setBoundedMap(clientDiffCache, cacheKey, hit, DIFF_CLIENT_CACHE_MAX)
    return hit
  }
  const inflight = clientDiffInflight.get(cacheKey)
  if (inflight)
    return inflight

  const promise = (async () => {
    try {
      const res = await fetch('/__desktop/source/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          file: filePath,
          hash,
          localPath: localPath || undefined,
          maxLines,
        }),
      })
      if (!res.ok)
        return null
      const body = await res.json().catch(() => null) as { found?: boolean, commit?: LocalCommitDiffResult } | null
      const value = body?.found && body.commit ? body.commit : null
      setBoundedMap(clientDiffCache, cacheKey, value, DIFF_CLIENT_CACHE_MAX)
      return value
    }
    catch {
      return null
    }
    finally {
      clientDiffInflight.delete(cacheKey)
    }
  })()
  clientDiffInflight.set(cacheKey, promise)
  return promise
}

export function loadCachedLocalCapabilities(): LocalDesktopCapabilities | null {
  if (clientCapsCache && Date.now() - clientCapsCache.at < CAPS_STORAGE_TTL_MS)
    return clientCapsCache.value
  try {
    const raw = readCraftStorage(CAPS_STORAGE_KEY)
    if (!raw)
      return null
    const parsed = JSON.parse(raw) as { at?: number, value?: LocalDesktopCapabilities } | null
    if (!parsed?.value || !Array.isArray(parsed.value.aiClis) || !parsed.at)
      return null
    if (Date.now() - parsed.at > CAPS_STORAGE_TTL_MS)
      return null
    clientCapsCache = { at: parsed.at, value: parsed.value }
    if (typeof parsed.value.homeDir === 'string' && parsed.value.homeDir)
      detectedHomeDir = parsed.value.homeDir
    if (typeof parsed.value.tzOffsetMinutes === 'number' && Number.isFinite(parsed.value.tzOffsetMinutes))
      detectedTzOffsetMinutes = parsed.value.tzOffsetMinutes
    return parsed.value
  }
  catch {
    return null
  }
}

export async function fetchLocalCapabilities(force = false): Promise<LocalDesktopCapabilities | null> {
  if (!force) {
    const warm = loadCachedLocalCapabilities()
    if (warm && clientCapsCache && Date.now() - clientCapsCache.at < CAPS_CLIENT_TTL_MS)
      return warm
  }
  if (!canCallLocalDesktopEndpoints())
    return loadCachedLocalCapabilities()
  if (!force && clientCapsInflight)
    return clientCapsInflight

  const promise = (async () => {
    try {
      const res = await fetch('/__desktop/capabilities', {
        headers: { Accept: 'application/json' },
      })
      if (!res.ok)
        return loadCachedLocalCapabilities()
      const body = await res.json().catch(() => null) as LocalDesktopCapabilities | null
      if (!body || !Array.isArray(body.aiClis))
        return loadCachedLocalCapabilities()
      if (typeof body.homeDir === 'string' && body.homeDir)
        detectedHomeDir = body.homeDir
      if (typeof body.tzOffsetMinutes === 'number' && Number.isFinite(body.tzOffsetMinutes))
        detectedTzOffsetMinutes = body.tzOffsetMinutes
      if (!hasSavedPreferredEditor() && Array.isArray(body.editors) && body.editors.length > 0 && isPreferredEditor(body.editors[0])) {
        detectedDefaultEditor = body.editors[0]
        notifyPreferredEditorSync(detectedDefaultEditor)
      }
      const now = Date.now()
      clientCapsCache = { at: now, value: body }
      try {
        writeCraftStorage(CAPS_STORAGE_KEY, JSON.stringify({ at: now, value: body }))
      }
      catch {}
      return body
    }
    catch {
      return loadCachedLocalCapabilities()
    }
    finally {
      clientCapsInflight = null
    }
  })()
  clientCapsInflight = promise
  return promise
}

export async function launchLocalAiCli(input: {
  tool: AiCliTool
  prompt: string
  model?: AntigravityNeonModel | ClaudeModel | CodexModel | string
  localPath?: string
}): Promise<{ ok: boolean, mode?: 'terminal' | 'app', terminal?: string, app?: string, model?: string, error?: string }> {
  if (!canCallLocalDesktopEndpoints())
    return { ok: false, error: 'Local desktop agent unavailable.' }
  try {
    const res = await fetch('/__desktop/ai/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await res.json().catch(() => null) as {
      ok?: boolean
      mode?: 'terminal' | 'app'
      terminal?: string
      app?: string
      model?: string
      error?: string
    } | null
    if (!res.ok || !body?.ok)
      return { ok: false, error: body?.error || `HTTP ${res.status}` }
    return {
      ok: true,
      mode: body.mode,
      terminal: body.terminal,
      app: body.app,
      model: body.model,
    }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not launch AI CLI.' }
  }
}

export async function startAiCouncilSession(input: {
  issueId: string
  issueTitle: string
  contextPrompt: string
  localPath?: string
  proposer?: AiCliTool
  reviewers?: AiCliTool[]
  models?: Partial<Record<AiCliTool, string>>
  maxRounds?: number
}): Promise<{ ok: boolean, session?: AiCouncilSession, error?: string }> {
  if (!canCallLocalDesktopEndpoints())
    return { ok: false, error: 'Local desktop agent unavailable.' }
  try {
    const res = await fetch('/__desktop/ai/council/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await res.json().catch(() => null) as { ok?: boolean, session?: AiCouncilSession, error?: string } | null
    if (!res.ok || !body?.ok || !body.session)
      return { ok: false, error: body?.error || `HTTP ${res.status}` }
    return { ok: true, session: body.session }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not start AI council.' }
  }
}

export async function fetchAiCouncilSession(id: string): Promise<AiCouncilSession | null> {
  if (!id || !canCallLocalDesktopEndpoints())
    return null
  try {
    const res = await fetch(`/__desktop/ai/council/${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
    })
    if (!res.ok)
      return null
    const body = await res.json().catch(() => null) as { ok?: boolean, session?: AiCouncilSession } | null
    return body?.ok && body.session ? body.session : null
  }
  catch {
    return null
  }
}

export async function submitAiCouncilReply(id: string, input: {
  turnId?: string
  provider?: AiCliTool | 'user'
  content: string
}): Promise<{ ok: boolean, session?: AiCouncilSession, error?: string }> {
  if (!id || !canCallLocalDesktopEndpoints())
    return { ok: false, error: 'Local desktop agent unavailable.' }
  try {
    const res = await fetch(`/__desktop/ai/council/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(input),
    })
    const body = await res.json().catch(() => null) as { ok?: boolean, session?: AiCouncilSession, error?: string } | null
    if (!res.ok || !body?.ok || !body.session)
      return { ok: false, error: body?.error || `HTTP ${res.status}` }
    return { ok: true, session: body.session }
  }
  catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not submit council reply.' }
  }
}

export async function cancelAiCouncilSession(id: string): Promise<AiCouncilSession | null> {
  if (!id || !canCallLocalDesktopEndpoints())
    return null
  try {
    const res = await fetch(`/__desktop/ai/council/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    })
    const body = await res.json().catch(() => null) as { ok?: boolean, session?: AiCouncilSession } | null
    return body?.ok && body.session ? body.session : null
  }
  catch {
    return null
  }
}

export function openFileInEditor(filePath: string, line?: string | null, col?: string | null, localPath?: string): boolean {
  const editor = getPreferredEditor()
  const isCustom = editor === 'custom'
  const customCommand = isCustom ? getCustomEditorCommand() : undefined
  if (filePath && canCallLocalDesktopEndpoints()) {
    void fetch('/__desktop/editor/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ editor, customCommand, file: filePath, line, col, localPath }),
    }).then((res) => {
      if (!res.ok && !isCustom) {
        const fallbackUrl = buildEditorFileUrl(editor, filePath, line, col, localPath)
        if (fallbackUrl)
          openExternalUrl(fallbackUrl)
      }
    }).catch(() => {
      if (!isCustom) {
        const fallbackUrl = buildEditorFileUrl(editor, filePath, line, col, localPath)
        if (fallbackUrl)
          openExternalUrl(fallbackUrl)
      }
    })
    return true
  }
  if (editor === 'custom')
    return false
  const url = buildEditorFileUrl(editor, filePath, line, col, localPath)
  if (!url)
    return false
  openExternalUrl(url)
  return true
}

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

export function upsertProfile(input: { url: string, project: string, readKey: string, triageToken?: string, name?: string }): BugProfile {
  const url = normalizeBugHost(input.url)
  const project = input.project.trim()
  const readKey = input.readKey.trim()
  const triageToken = (input.triageToken ?? '').trim() || undefined
  const name = (input.name ?? '').trim() || project || new URL(url).hostname
  const store = loadProfiles()
  const existing = store.profiles.find(p => p.url === url && p.project === project)
  if (existing) {
    existing.readKey = readKey
    if (triageToken !== undefined)
      existing.triageToken = triageToken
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
    ...(triageToken ? { triageToken } : {}),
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

export function saveProfileTriageToken(profileId: string, triageToken: string): BugProfile | null {
  const store = loadProfiles()
  const target = store.profiles.find(p => p.id === profileId)
  if (!target)
    return null
  const clean = triageToken.trim()
  target.triageToken = clean || undefined
  saveProfiles(store)
  void postOverrideLocalProject({ id: profileId, triageToken: clean || null })
  notifyOtherWindows({ type: 'hq:sync', reason: 'token' })
  return target
}

export function saveProfileLocalPath(profileId: string, localPath: string): BugProfile | null {
  const store = loadProfiles()
  const target = store.profiles.find(p => p.id === profileId)
  if (!target)
    return null
  const clean = localPath.trim()
  target.localPath = clean || undefined
  saveProfiles(store)
  void postOverrideLocalProject({ id: profileId, localPath: clean || null })
  notifyOtherWindows({ type: 'hq:sync', reason: 'localPath' })
  return target
}

export async function testBugConnection(profile: BugProfile): Promise<{
  ok: boolean
  latencyMs: number
  issueCount?: number
  error?: string
}> {
  const started = Date.now()
  try {
    const res = await fetch(`${profile.url}/api/projects/${encodeURIComponent(profile.project)}/issues`, {
      headers: {
        Authorization: `Bearer ${profile.readKey}`,
        Accept: 'application/json',
      },
    })
    const latencyMs = Math.max(1, Date.now() - started)
    if (!res.ok)
      return { ok: false, latencyMs, error: `HTTP ${res.status}` }
    const body = await res.json().catch(() => null) as { issues?: unknown[] } | null
    const issueCount = Array.isArray(body?.issues) ? body.issues.length : 0
    return { ok: true, latencyMs, issueCount }
  }
  catch (err) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : 'Connection failed',
    }
  }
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
  const existingByKey = new Map<string, BugProfile>()
  for (const prev of existing.profiles) {
    existingByKey.set(prev.id, prev)
    existingByKey.set(`${prev.url}|${prev.project}`, prev)
  }
  // A loop, not an inline filter: see the note in issue-filters.ts. A wrong answer
  // here would drop workspaces the user added by hand.
  const manualOnly: BugProfile[] = []
  for (const saved of existing.profiles) {
    if (!saved.source || saved.source === 'saved')
      manualOnly.push(saved)
  }
  const merged: BugProfile[] = []
  const seen = new Set<string>()

  for (const raw of snapshot.profiles) {
    if (!raw.url || !raw.readKey || !raw.project)
      continue
    const key = `${raw.url}|${raw.project}`
    if (seen.has(key))
      continue
    seen.add(key)
    const prev = existingByKey.get(raw.id) ?? existingByKey.get(key)
    const triageToken = raw.triageToken || prev?.triageToken
    const localPath = raw.localPath || prev?.localPath
    merged.push({
      id: raw.id,
      name: raw.name,
      url: raw.url,
      project: raw.project,
      readKey: raw.readKey,
      ...(triageToken ? { triageToken } : {}),
      source: raw.source ?? 'env',
      ...(localPath ? { localPath } : {}),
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
  geminiApiKey?: string
}): Promise<{ store: StoredProfiles, snapshot: LocalDiscoverySnapshot }> {
  const snapshot = await saveDesktopDiscoverySettings(input)
  const store = snapshot.agentAvailable ? mergeDiscoveredProfiles(snapshot) : loadProfiles()
  notifyOtherWindows({ type: 'hq:sync', reason: 'settings' })
  return { store, snapshot }
}

export function openBugSettings(pane?: string): boolean {
  return openNativeSettingsWindow('BugHQ', pane)
}

export function preloadBugSettings(): void {
  preloadNativeSettingsWindow('BugHQ')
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
  const rawStatus = String(raw.status ?? 'unresolved').toLowerCase()
  const rawSnoozed = raw.snoozed_until ? String(raw.snoozed_until) : (raw.snoozedUntil ? String(raw.snoozedUntil) : null)
  const snoozeTs = rawSnoozed ? Date.parse(rawSnoozed) : Number.NaN
  const isActivelySnoozed = Number.isFinite(snoozeTs) && snoozeTs > Date.now()
  const status = rawStatus === 'unresolved' && isActivelySnoozed ? 'snoozed' : rawStatus
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? 'Untitled error'),
    culprit: String(raw.culprit ?? ''),
    errorType: String(raw.error_type ?? raw.errorType ?? 'Error'),
    level: String(raw.level ?? 'error').toLowerCase(),
    status,
    count: Number(raw.count ?? 1) || 0,
    firstSeen: raw.first_seen ? String(raw.first_seen) : (raw.firstSeen ? String(raw.firstSeen) : null),
    lastSeen: raw.last_seen ? String(raw.last_seen) : (raw.lastSeen ? String(raw.lastSeen) : null),
    ...(rawSnoozed ? { snoozedUntil: rawSnoozed } : {}),
    usersAffected: raw.users_affected != null ? Number(raw.users_affected) || 0 : undefined,
    assigneeEmail: raw.assignee_email ? String(raw.assignee_email) : (raw.assigneeEmail ? String(raw.assigneeEmail) : null),
    priority: (raw.priority === 'low' || raw.priority === 'high' || raw.priority === 'critical' ? raw.priority : 'medium'),
    resolvedInRelease: raw.resolved_in_release ? String(raw.resolved_in_release) : null,
    substatus: raw.substatus ? String(raw.substatus) : null,
    sparkline: Array.isArray(raw.sparkline) ? raw.sparkline.map(n => Number(n) || 0) : undefined,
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
    url: raw.url ? String(raw.url) : undefined,
    browser: raw.browser ? String(raw.browser) : undefined,
    os: raw.os ? String(raw.os) : undefined,
    framework: raw.framework ? String(raw.framework) : undefined,
    metadata: raw.metadata ?? undefined,
    userContext: raw.user_context ?? raw.userContext ?? undefined,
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

export function summarizeIssueCounts(issues: BugIssue[]): {
  total: number
  unresolved: number
  resolved: number
  ignored: number
  snoozed: number
  events: number
} {
  let unresolved = 0
  let resolved = 0
  let ignored = 0
  let snoozed = 0
  let events = 0
  for (const item of issues) {
    events += Number(item.count) || 0
    if (item.status === 'resolved')
      resolved++
    else if (item.status === 'ignored')
      ignored++
    else if (item.status === 'snoozed')
      snoozed++
    else
      unresolved++
  }
  return { total: issues.length, unresolved, resolved, ignored, snoozed, events }
}

function formatShortClockTime(date: Date): string {
  let h = date.getHours()
  let m = date.getMinutes()
  // ZigJS returns UTC from getHours(); apply real macOS timezone offset from local agent when known.
  if (detectedTzOffsetMinutes !== null && date.getTimezoneOffset() === 0 && detectedTzOffsetMinutes !== 0) {
    const shifted = new Date(date.getTime() + detectedTzOffsetMinutes * 60_000)
    h = shifted.getUTCHours()
    m = shifted.getUTCMinutes()
  }
  const mm = String(m).padStart(2, '0')
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${mm} ${suffix}`
}

export async function fetchBugDashboard(
  profile: BugProfile,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ issues: BugIssue[], usage: BugUsageMeter[], counts: { total: number, unresolved: number, resolved: number, ignored: number, snoozed: number, events: number }, fetchedAt: string }> {
  const [issuesRes, usageRes] = await Promise.all([
    apiGet(profile.url, `/api/projects/${encodeURIComponent(profile.project)}/issues`, profile.readKey, fetcher),
    apiGet(profile.url, '/api/v1/usage', profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
  ])
  if (!issuesRes.ok)
    throw new Error(issuesRes.body?.error || `BugHQ returned HTTP ${issuesRes.status}.`)
  const rawList = Array.isArray(issuesRes.body) ? issuesRes.body : (Array.isArray(issuesRes.body?.issues) ? issuesRes.body.issues : [])
  const issues: BugIssue[] = rawList.map((item: any) => normalizeIssue(item))
  return {
    issues,
    usage: usageRes.ok ? parseUsageMeters(usageRes.body) : [],
    counts: summarizeIssueCounts(issues),
    fetchedAt: formatShortClockTime(new Date()),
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
  const token = profile.triageToken || profile.readKey
  const res = await apiPost(
    profile.url,
    `/api/projects/${encodeURIComponent(profile.project)}/issues/${encodeURIComponent(issueId)}/status`,
    token,
    { status },
    fetcher,
  )
  if (!res.ok) {
    if (res.status === 401 && !profile.triageToken)
      throw new Error('Read-only key cannot change status. Add a Triage API Token in Settings or resolve in Web.')
    throw new Error(res.body?.error || `Could not update issue status (HTTP ${res.status}).`)
  }
  return true
}

export async function snoozeIssue(
  profile: BugProfile,
  issueId: string,
  duration: '1h' | '4h' | '1d' | '1w' | null,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<string | null> {
  const token = profile.triageToken || profile.readKey
  const res = await apiPost(
    profile.url,
    `/api/projects/${encodeURIComponent(profile.project)}/issues/${encodeURIComponent(issueId)}/status`,
    token,
    { snooze: duration },
    fetcher,
  )
  if (!res.ok) {
    if (res.status === 401 && !profile.triageToken)
      throw new Error('Read-only key cannot snooze issues. Add a Triage API Token in Settings or snooze in Web.')
    throw new Error(res.body?.error || `Could not snooze issue (HTTP ${res.status}).`)
  }
  return res.body?.snoozed_until ? String(res.body.snoozed_until) : null
}

export async function bulkUpdateIssueStatus(
  profile: BugProfile,
  issueIds: string[],
  status: 'resolved' | 'unresolved' | 'ignored',
  fetcher: typeof fetch = globalThis.fetch,
): Promise<number> {
  const ids = issueIds.map(String).filter(Boolean).slice(0, 50)
  if (ids.length === 0)
    return 0
  const token = profile.triageToken || profile.readKey
  const res = await apiPost(
    profile.url,
    `/api/projects/${encodeURIComponent(profile.project)}/issues/status`,
    token,
    { ids, status },
    fetcher,
  )
  if (!res.ok) {
    if (res.status === 401 && !profile.triageToken)
      throw new Error('Read-only key cannot bulk triage. Add a Triage API Token in Settings or resolve in Web.')
    throw new Error(res.body?.error || `Could not bulk update issues (HTTP ${res.status}).`)
  }
  return Number(res.body?.updated ?? ids.length)
}

export async function fetchIssueAutofix(
  profile: BugProfile,
  issueId: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<BugAutofixState> {
  const token = profile.triageToken || profile.readKey
  try {
    const res = await apiGet(profile.url, `/api/issues/${encodeURIComponent(issueId)}/autofix`, token, fetcher)
    if (res.status === 401 || res.status === 403)
      return { available: false, reason: 'Open in Web for server-side GitHub PR Autofix, or use Copy AI Prompt below.' }
    if (!res.ok)
      return { available: false, reason: res.body?.error || `Autofix unavailable (HTTP ${res.status}).` }
    return {
      available: true,
      enabled: res.body?.enabled !== false,
      canRun: Boolean(res.body?.can_run),
      repository: res.body?.repository ?? null,
      provider: res.body?.provider ? String(res.body.provider) : undefined,
      run: res.body?.run ?? null,
    }
  }
  catch {
    return { available: false, reason: 'Could not reach BugHQ Autofix.' }
  }
}

export async function triggerIssueAutofix(
  profile: BugProfile,
  issueId: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<BugAutofixState> {
  const token = profile.triageToken || profile.readKey
  const res = await apiPost(profile.url, `/api/issues/${encodeURIComponent(issueId)}/autofix`, token, {}, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Could not start AI Autofix (HTTP ${res.status}).`)
  return {
    available: true,
    enabled: true,
    canRun: true,
    run: res.body?.run ?? null,
  }
}

export function buildProjectSentryDsn(profile: BugProfile | null): string {
  if (!profile)
    return ''
  try {
    const parsed = new URL(profile.url)
    return `${parsed.protocol}//${encodeURIComponent(profile.readKey)}@${parsed.host}/${encodeURIComponent(profile.project)}`
  }
  catch {
    return `${profile.url}/${profile.project}`
  }
}

export function maskProjectSentryDsn(profile: BugProfile | null): string {
  if (!profile)
    return ''
  try {
    const parsed = new URL(profile.url)
    return `${parsed.protocol}//${maskBugKey(profile.readKey)}@${parsed.host}/${encodeURIComponent(profile.project)}`
  }
  catch {
    return `${profile.url}/${profile.project}`
  }
}

export function buildStacksEnvSnippet(profile: BugProfile | null): string {
  if (!profile)
    return ''
  return [
    `BUGHQ_URL=${profile.url.replace(/\/+$/, '')}`,
    `BUGHQ_PROJECT_ID=${profile.project}`,
    `BUGHQ_READ_KEY=${profile.readKey}`,
  ].join('\n')
}

export function buildProjectMcpEndpoint(profile: BugProfile | null): string {
  const host = (profile?.url || DEFAULT_BUG_URL).replace(/\/+$/, '')
  return `${host}/mcp`
}

export async function fetchIssueComments(
  profile: BugProfile,
  issueId: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<BugIssueComment[]> {
  try {
    const res = await apiGet(profile.url, `/api/issues/${encodeURIComponent(issueId)}/comments`, profile.readKey, fetcher)
    if (!res.ok || !Array.isArray(res.body?.comments))
      return []
    return res.body.comments.map((c: any) => ({
      id: String(c.id ?? ''),
      authorEmail: String(c.author_email ?? 'member'),
      body: String(c.body ?? ''),
      createdAt: String(c.created_at ?? ''),
    }))
  }
  catch {
    return []
  }
}

export async function postIssueComment(
  profile: BugProfile,
  issueId: string,
  bodyText: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<BugIssueComment> {
  const token = profile.triageToken || profile.readKey
  const res = await apiPost(profile.url, `/api/issues/${encodeURIComponent(issueId)}/comments`, token, { body: bodyText }, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Could not post comment (HTTP ${res.status}).`)
  const c = res.body?.comment ?? {}
  return {
    id: String(c.id ?? `c-${Date.now()}`),
    authorEmail: String(c.author_email ?? 'you'),
    body: String(c.body ?? bodyText),
    createdAt: String(c.created_at ?? new Date().toISOString()),
  }
}

export async function updateIssueWorkflow(
  profile: BugProfile,
  issueId: string,
  patch: { priority?: 'low' | 'medium' | 'high' | 'critical', assignee_email?: string | null, resolved_in_release?: string | null },
  fetcher: typeof fetch = globalThis.fetch,
): Promise<boolean> {
  const token = profile.triageToken || profile.readKey
  const res = await fetcher(`${profile.url}/api/issues/${encodeURIComponent(issueId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(patch),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error || `Could not update issue (HTTP ${res.status}).`)
  }
  return true
}

export async function fetchProjectObservability(
  profile: BugProfile,
  fetcher: typeof fetch = globalThis.fetch,
  force = false,
): Promise<BugObservabilitySnapshot> {
  const useCache = fetcher === globalThis.fetch
  const cacheKey = `${profile.url}|${profile.project}`
  if (useCache && !force) {
    const cached = clientObsCache.get(cacheKey)
    if (cached && Date.now() - cached.at < OBS_CLIENT_TTL_MS)
      return cached.value
    const inflight = clientObsInflight.get(cacheKey)
    if (inflight)
      return inflight
  }

  const run = (async (): Promise<BugObservabilitySnapshot> => {
    const slug = encodeURIComponent(profile.project)
    const [perf, crons, uptimes, replays, feedback] = await Promise.all([
      apiGet(profile.url, `/api/projects/${slug}/performance`, profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
      apiGet(profile.url, `/api/projects/${slug}/cron-monitors`, profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
      apiGet(profile.url, `/api/projects/${slug}/uptime-monitors`, profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
      apiGet(profile.url, `/api/projects/${slug}/replays`, profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
      apiGet(profile.url, `/api/projects/${slug}/feedback`, profile.readKey, fetcher).catch(() => ({ ok: false, status: 0, body: null })),
    ])
    const snap: BugObservabilitySnapshot = {
      performance: perf.ok && perf.body?.summary ? perf.body.summary : null,
      transactions: perf.ok && Array.isArray(perf.body?.transactions) ? perf.body.transactions.slice(0, 12) : [],
      nPlusOne: perf.ok && Array.isArray(perf.body?.n_plus_one) ? perf.body.n_plus_one.slice(0, 8) : [],
      cronMonitors: crons.ok && Array.isArray(crons.body?.monitors) ? crons.body.monitors : [],
      uptimeMonitors: uptimes.ok && Array.isArray(uptimes.body?.monitors) ? uptimes.body.monitors : [],
      replays: replays.ok && Array.isArray(replays.body?.replays) ? replays.body.replays : [],
      feedback: feedback.ok && Array.isArray(feedback.body?.feedback) ? feedback.body.feedback : [],
    }
    if (useCache)
      clientObsCache.set(cacheKey, { at: Date.now(), value: snap })
    return snap
  })()

  if (!useCache)
    return run
  clientObsInflight.set(cacheKey, run)
  try {
    return await run
  }
  finally {
    clientObsInflight.delete(cacheKey)
  }
}

export async function fetchProjectIngestRules(
  profile: BugProfile,
  fetcher: typeof fetch = globalThis.fetch,
  force = false,
): Promise<ProjectIngestRules | null> {
  const useCache = fetcher === globalThis.fetch
  const cacheKey = `${profile.url}|${profile.project}|${profile.triageToken ? 1 : 0}`
  if (useCache && !force) {
    const cached = clientRulesCache.get(cacheKey)
    if (cached && Date.now() - cached.at < RULES_CLIENT_TTL_MS)
      return cached.value
    const inflight = clientRulesInflight.get(cacheKey)
    if (inflight)
      return inflight
  }

  const run = (async (): Promise<ProjectIngestRules | null> => {
    try {
      const slug = encodeURIComponent(profile.project)
      const res = await apiGet(profile.url, `/api/projects/${slug}/ingest-rules`, profile.triageToken || profile.readKey, fetcher)
      if (!res.ok || !res.body)
        return null
      const r = res.body.rules ?? res.body
      const parsed: ProjectIngestRules = {
        filter_bots: Boolean(r.filter_bots ?? true),
        filter_extensions: Boolean(r.filter_extensions ?? true),
        filter_localhost: Boolean(r.filter_localhost ?? false),
        filter_legacy_browsers: Boolean(r.filter_legacy_browsers ?? false),
        pii_scrubbing: Boolean(r.pii_scrubbing ?? true),
        spike_limit_per_min: Number(r.spike_limit_per_min ?? 0) || 0,
        sample_rate: typeof r.sample_rate === 'number' ? r.sample_rate : 1,
      }
      if (useCache)
        clientRulesCache.set(cacheKey, { at: Date.now(), value: parsed })
      return parsed
    }
    catch {
      return null
    }
  })()

  if (!useCache)
    return run
  clientRulesInflight.set(cacheKey, run)
  try {
    return await run
  }
  finally {
    clientRulesInflight.delete(cacheKey)
  }
}

export async function updateProjectIngestRules(
  profile: BugProfile,
  patch: Partial<ProjectIngestRules>,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<ProjectIngestRules> {
  const token = profile.triageToken || profile.readKey
  const slug = encodeURIComponent(profile.project)
  const res = await fetcher(`${profile.url}/api/projects/${slug}/ingest-rules`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(patch),
  })
  const body = await res.json().catch(() => null) as any
  if (!res.ok) {
    if (res.status === 401 && !profile.triageToken)
      throw new Error('Read-only key cannot edit ingest rules. Add a Triage API Token in Settings.')
    throw new Error(body?.error || `Could not update ingest rules (HTTP ${res.status}).`)
  }
  const r = body?.rules ?? body ?? patch
  const next: ProjectIngestRules = {
    filter_bots: Boolean(r.filter_bots ?? true),
    filter_extensions: Boolean(r.filter_extensions ?? true),
    filter_localhost: Boolean(r.filter_localhost ?? false),
    filter_legacy_browsers: Boolean(r.filter_legacy_browsers ?? false),
    pii_scrubbing: Boolean(r.pii_scrubbing ?? true),
    spike_limit_per_min: Number(r.spike_limit_per_min ?? 0) || 0,
    sample_rate: typeof r.sample_rate === 'number' ? r.sample_rate : 1,
  }
  if (fetcher === globalThis.fetch) {
    const cacheKey = `${profile.url}|${profile.project}|${profile.triageToken ? 1 : 0}`
    clientRulesCache.set(cacheKey, { at: Date.now(), value: next })
  }
  return next
}

export async function createProjectUptimeMonitor(
  profile: BugProfile,
  input: { name: string, url: string, interval_seconds?: number },
  fetcher: typeof fetch = globalThis.fetch,
): Promise<boolean> {
  const token = profile.triageToken || profile.readKey
  const slug = encodeURIComponent(profile.project)
  const res = await apiPost(profile.url, `/api/projects/${slug}/uptime-monitors`, token, input, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Could not create uptime monitor (HTTP ${res.status}).`)
  return true
}

export async function createProjectCronMonitor(
  profile: BugProfile,
  input: { slug: string, name: string, schedule: string },
  fetcher: typeof fetch = globalThis.fetch,
): Promise<boolean> {
  const token = profile.triageToken || profile.readKey
  const slug = encodeURIComponent(profile.project)
  const res = await apiPost(profile.url, `/api/projects/${slug}/cron-monitors`, token, input, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Could not create cron monitor (HTTP ${res.status}).`)
  return true
}

export async function triggerProjectUptimeCheck(
  profile: BugProfile,
  monitorId: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ status: string, latencyMs: number | null }> {
  const token = profile.triageToken || profile.readKey
  const slug = encodeURIComponent(profile.project)
  const res = await apiPost(profile.url, `/api/projects/${slug}/uptime-monitors/${encodeURIComponent(monitorId)}/check`, token, {}, fetcher)
  if (!res.ok)
    throw new Error(res.body?.error || `Uptime check failed (HTTP ${res.status}).`)
  return {
    status: String(res.body?.status ?? res.body?.monitor?.status ?? 'up'),
    latencyMs: typeof res.body?.latency_ms === 'number' ? res.body.latency_ms : (typeof res.body?.monitor?.last_latency_ms === 'number' ? res.body.monitor.last_latency_ms : null),
  }
}

export function buildBrowserSdkSnippet(profile: BugProfile | null): string {
  if (!profile)
    return ''
  const host = profile.url.replace(/\/+$/, '')
  return `<script src="${host}/sdk.js" data-key="${profile.readKey}" data-project="${profile.project}" async></script>`
}

export function buildNPlusOneFixPrompt(input: {
  query: string
  count: number
  totalDurationMs: number
  projectName?: string
  localPath?: string
}): string {
  return [
    `Fix this N+1 SQL query detected by BugHQ APM:`,
    '',
    '## Finding',
    `- Project: ${input.projectName || 'BugHQ workspace'}`,
    ...(input.localPath ? [`- Local repo: ${input.localPath}`] : []),
    `- Repeated SQL pattern: \`${input.query}\``,
    `- Execution count per trace: ${input.count}x (${Math.round(input.totalDurationMs)}ms total)`,
    '',
    '## Instructions',
    '1. Locate where this query executes inside a loop or per-record resolver.',
    '2. Replace the N+1 queries with a single batched IN(...) query, JOIN, or eager-loaded relation.',
    '3. Add or update a regression test verifying bounded query count.',
  ].join('\n')
}
