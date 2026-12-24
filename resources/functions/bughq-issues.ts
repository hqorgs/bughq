/**
 * Shared BugHQ issue, stack-trace, event-context, and AI resolution helpers.
 *
 * Imported across the web app, webview desktop app, native macOS app, and
 * native iOS/Android app so formatting, stack parsing, and AI fix prompts stay
 * identical on every surface.
 */

export interface SharedIssue {
  id: string
  title: string
  culprit: string
  errorType: string
  level: string
  status: string
  count: number
  firstSeen: string | null
  lastSeen: string | null
  usersAffected?: number
}

export interface SharedIssueEvent {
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

export interface ParsedStackFrame {
  func: string
  file: string
  base: string
  dir: string
  line: string | null
  col: string | null
  isApp: boolean
  isCrash: boolean
}

export interface ParsedStackException {
  type: string
  message: string
  isCause: boolean
  frames: ParsedStackFrame[]
  appCount: number
  systemCount: number
}

export interface ParsedBreadcrumb {
  category: string
  message: string
  level: string
  time: string
}

export interface ParsedEventContext {
  tags: Array<{ key: string, value: string }>
  breadcrumbs: ParsedBreadcrumb[]
  userRows: Array<{ key: string, value: string }>
  metaRows: Array<{ label: string, value: string }>
  sdkLabel: string
}

export interface AiPromptSourceSnippet {
  displayPath: string
  language?: string
  line: number
  lines: Array<{ number: number, text: string, isError?: boolean }>
}

export interface AiPromptBlame {
  shortHash: string
  author: string
  summary: string
  relativeTime?: string
}

export interface AiPromptCommitEntry {
  shortHash: string
  author: string
  summary: string
  relativeTime?: string
}

export interface AiPromptInput {
  issue: Pick<SharedIssue, 'id' | 'title' | 'culprit' | 'errorType' | 'level' | 'status' | 'count' | 'firstSeen' | 'lastSeen'>
  event?: SharedIssueEvent | null
  projectName?: string
  projectSlug?: string
  localPath?: string
  issueUrl?: string
  sourceSnippet?: AiPromptSourceSnippet | null
  blame?: AiPromptBlame | null
  recentCommits?: AiPromptCommitEntry[]
}

export type PreferredEditor = 'zed' | 'antigravity' | 'cursor' | 'vscode' | 'windsurf' | 'sublime' | 'webstorm' | 'custom'
export type AiCliTool = 'claude' | 'codex' | 'agy'
export type AntigravityNeonModel = 'gemini-4-neon-high' | 'gemini-4-neon-xhigh' | 'gemini-4-neon-medium' | 'gemini-4-neon-low' | 'gemini-2.5-pro'
export type ClaudeModel = 'claude-opus-4-6' | 'claude-sonnet-4-6' | 'claude-haiku-4-5'
export type CodexModel = 'gpt-5.4' | 'gpt-5.3-codex' | 'o3' | 'gpt-5.4-mini'
export type IssueSortMode = 'recent' | 'count' | 'velocity'

export const DEFAULT_ANTIGRAVITY_MODEL: AntigravityNeonModel = 'gemini-4-neon-high'
export const DEFAULT_CLAUDE_MODEL: ClaudeModel = 'claude-opus-4-6'
export const DEFAULT_CODEX_MODEL: CodexModel = 'gpt-5.4'

export const EDITOR_OPTIONS: ReadonlyArray<{ id: PreferredEditor, label: string }> = [
  { id: 'zed', label: 'Zed' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'vscode', label: 'VS Code' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'sublime', label: 'Sublime' },
  { id: 'webstorm', label: 'WebStorm' },
  { id: 'custom', label: 'Custom' },
]

export const ANTIGRAVITY_MODEL_OPTIONS: ReadonlyArray<{ id: AntigravityNeonModel, label: string, shortLabel: string }> = [
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', shortLabel: 'Neon High' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)', shortLabel: 'Neon XHigh' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)', shortLabel: 'Neon Med' },
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)', shortLabel: 'Neon Low' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', shortLabel: 'Gemini 2.5' },
]

export const CLAUDE_MODEL_OPTIONS: ReadonlyArray<{ id: ClaudeModel, label: string, shortLabel: string }> = [
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6 (Max)', shortLabel: 'Opus 4.6' },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', shortLabel: 'Sonnet 4.6' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', shortLabel: 'Haiku 4.5' },
]

export const CODEX_MODEL_OPTIONS: ReadonlyArray<{ id: CodexModel, label: string, shortLabel: string }> = [
  { id: 'gpt-5.4', label: 'GPT-5.4 (ChatGPT Pro)', shortLabel: 'GPT-5.4' },
  { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', shortLabel: 'GPT-5.3' },
  { id: 'o3', label: 'OpenAI o3', shortLabel: 'o3' },
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', shortLabel: 'GPT-5.4 Mini' },
]

export function isPreferredEditor(value: unknown): value is PreferredEditor {
  return value === 'zed'
    || value === 'antigravity'
    || value === 'cursor'
    || value === 'vscode'
    || value === 'windsurf'
    || value === 'sublime'
    || value === 'webstorm'
    || value === 'custom'
}

export function isAntigravityNeonModel(value: unknown): value is AntigravityNeonModel {
  return value === 'gemini-4-neon-high'
    || value === 'gemini-4-neon-xhigh'
    || value === 'gemini-4-neon-medium'
    || value === 'gemini-4-neon-low'
    || value === 'gemini-2.5-pro'
}

export function isClaudeModel(value: unknown): value is ClaudeModel {
  return value === 'claude-opus-4-6'
    || value === 'claude-sonnet-4-6'
    || value === 'claude-haiku-4-5'
}

export function isCodexModel(value: unknown): value is CodexModel {
  return value === 'gpt-5.4'
    || value === 'gpt-5.3-codex'
    || value === 'o3'
    || value === 'gpt-5.4-mini'
}

export function formatEditorName(editor: PreferredEditor): string {
  return EDITOR_OPTIONS.find(e => e.id === editor)?.label ?? 'Zed'
}

export function formatAntigravityModelShort(model: AntigravityNeonModel): string {
  return ANTIGRAVITY_MODEL_OPTIONS.find(m => m.id === model)?.shortLabel ?? 'Neon High'
}

export function formatClaudeModelShort(model: ClaudeModel): string {
  return CLAUDE_MODEL_OPTIONS.find(m => m.id === model)?.shortLabel ?? 'Opus 4.6'
}

export function formatCodexModelShort(model: CodexModel): string {
  return CODEX_MODEL_OPTIONS.find(m => m.id === model)?.shortLabel ?? 'GPT-5.4'
}

export function formatAiProviderDisplayName(tool: AiCliTool): string {
  if (tool === 'agy')
    return 'Gemini'
  if (tool === 'codex')
    return 'ChatGPT'
  return 'Claude'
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
  const num = Number(n) || 0
  if (num >= 1_000_000)
    return `${(num / 1_000_000).toFixed(1)}M`
  if (num >= 1_000)
    return `${(num / 1_000).toFixed(1)}k`
  return String(num)
}

export function computeHealthScore(unresolved: number, total: number): number {
  if (total <= 0 || unresolved <= 0)
    return 100
  return Math.max(12, Math.round(100 - Math.min(88, unresolved * 9)))
}

export function severityTone(level: string | null | undefined): { label: string, color: string, softBg: string } {
  const normalized = String(level || 'error').toLowerCase()
  if (normalized === 'fatal')
    return { label: 'FATAL', color: '#D7585E', softBg: '#D7585E24' }
  if (normalized === 'warning')
    return { label: 'WARNING', color: '#d97706', softBg: '#d9770620' }
  if (normalized === 'info' || normalized === 'debug')
    return { label: normalized.toUpperCase(), color: '#2563eb', softBg: '#2563eb20' }
  return { label: 'ERROR', color: '#ea580c', softBg: '#ea580c20' }
}

export function statusTone(status: string | null | undefined): { label: string, color: string, softBg: string } {
  const normalized = String(status || 'unresolved').toLowerCase()
  if (normalized === 'resolved')
    return { label: 'Resolved', color: '#059669', softBg: '#05966920' }
  if (normalized === 'ignored')
    return { label: 'Ignored', color: '#64748b', softBg: '#64748b20' }
  if (normalized === 'snoozed')
    return { label: 'Snoozed', color: '#7c3aed', softBg: '#7c3aed20' }
  return { label: 'Unresolved', color: '#ea580c', softBg: '#ea580c20' }
}

function isVendorFile(file: string): boolean {
  return /node_modules|node:internal|[\\/]vendor[\\/]|\.pantry[\\/]|[\\/]\.next[\\/]server|[\\/]site-packages[\\/]|[\\/]dist-packages[\\/]|[\\/]usr[\\/]lib[\\/]python|[\\/]go[\\/]src[\\/]runtime[\\/]|libsystem_|AppKit|UIKit|CoreFoundation|Foundation\.framework|[\\/]\.cargo[\\/]registry|[\\/]rustc[\\/]|[\\/]gems[\\/]|[\\/]zig[\\/]lib[\\/]std[\\/]/i.test(file)
}

function cleanFilePath(file: string): string {
  return String(file || '')
    .replace(/^webpack-internal:\/\/\//, '')
    .replace(/^webpack:\/\/\/?(_N_E\/)?/, '')
    .replace(/^file:\/\//, '')
    .replace(/^\.\//, '')
    .replace(/[?#].*$/, '')
    .trim()
}

function splitFilePath(file: string): { base: string, dir: string } {
  const clean = cleanFilePath(file)
  if (!clean)
    return { base: '', dir: '' }
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  if (idx < 0)
    return { base: clean, dir: '' }
  return { base: clean.slice(idx + 1) || clean, dir: clean.slice(0, idx + 1) }
}

function parseFrameLocation(loc: string): { file: string, line: string | null, col: string | null } {
  const match = String(loc || '').trim().match(/^(.*?):(\d+)(?::(\d+))?$/)
  if (match)
    return { file: cleanFilePath(match[1] ?? ''), line: match[2] ?? null, col: match[3] ?? null }
  return { file: cleanFilePath(loc), line: null, col: null }
}

function buildFrame(func: string, loc: string): ParsedStackFrame {
  const { file, line, col } = parseFrameLocation(loc)
  const { base, dir } = splitFilePath(file)
  const cleanFunc = String(func || '').replace(/^\{|\}$/g, '').trim() || '<anonymous>'
  return {
    func: cleanFunc,
    file,
    base,
    dir,
    line,
    col,
    isApp: Boolean(file) && !isVendorFile(file),
    isCrash: false,
  }
}

const STACK_PARSE_CACHE_MAX = 32
const stackParseCache = new Map<string, ParsedStackException[]>()

export function parseStackTrace(
  stackStr: string | null | undefined,
  fallbackType?: string | null,
  fallbackMessage?: string | null,
): ParsedStackException[] {
  const rawStack = String(stackStr || '').trim()
  if (!rawStack)
    return []

  const cacheKey = `${fallbackType || ''}\0${fallbackMessage || ''}\0${rawStack}`
  const cached = stackParseCache.get(cacheKey)
  if (cached) {
    stackParseCache.delete(cacheKey)
    stackParseCache.set(cacheKey, cached)
    return cached
  }

  const groups: ParsedStackException[] = []
  let current: ParsedStackException | null = null

  const pushHeader = (text: string, isCause: boolean): ParsedStackException => {
    const idx = text.indexOf(': ')
    const type = idx === -1 ? text.trim() : text.slice(0, idx).trim()
    const message = idx === -1 ? '' : text.slice(idx + 2).trim()
    const next: ParsedStackException = {
      type: type || fallbackType || 'Error',
      message,
      isCause,
      frames: [],
      appCount: 0,
      systemCount: 0,
    }
    groups.push(next)
    return next
  }

  const ensureGroup = (): ParsedStackException => current ?? pushHeader(`${fallbackType || 'Error'}: ${fallbackMessage || ''}`, false)

  const rawLines = rawStack.split('\n')
  let pendingGoFunc = ''
  let pendingRustFunc = ''
  let lastWasPythonFrame = false

  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\s+$/, '')
    if (!line.trim()) {
      pendingGoFunc = ''
      pendingRustFunc = ''
      lastWasPythonFrame = false
      continue
    }
    if (/^Traceback \(most recent call last\):$/i.test(line.trim())) {
      lastWasPythonFrame = false
      continue
    }
    const cause = line.match(/^Caused by:\s*(.*)$/i)
    if (cause) {
      pendingGoFunc = ''
      pendingRustFunc = ''
      lastWasPythonFrame = false
      current = pushHeader(cause[1] ?? '', true)
      continue
    }
    // Zig stack frame: `/path/to/file.zig:42:19: 0x104a in handle (app)`
    const zigFrame = line.match(/^\s*([^\s:]+\.zig):(\d+):(\d+):\s+0x[0-9a-f]+\s+in\s+([^\s(]+)/i)
    if (zigFrame) {
      pendingGoFunc = ''
      pendingRustFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(zigFrame[4] ?? '<zig>', `${zigFrame[1]}:${zigFrame[2]}:${zigFrame[3]}`))
      continue
    }
    // Ruby / Rails frame: `app/controllers/orders_controller.rb:88:in `create'`
    const rubyFrame = line.match(/^\s*(?:from\s+)?([^\s:]+\.rb):(\d+):in\s+[`']([^`']+)[`']\s*$/i)
    if (rubyFrame) {
      pendingGoFunc = ''
      pendingRustFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(rubyFrame[3] ?? '<ruby>', `${rubyFrame[1]}:${rubyFrame[2]}`))
      continue
    }
    // Rust backtrace numbered function header: `   0: my_crate::orders::charge`
    const rustFunc = line.match(/^\s*\d+:\s+(?:0x[0-9a-f]+\s+-\s+)?([a-zA-Z0-9_<>:]+(?:::[a-zA-Z0-9_<>:{}]+)+)\s*$/)
    if (rustFunc) {
      pendingGoFunc = ''
      pendingRustFunc = rustFunc[1] ?? ''
      lastWasPythonFrame = false
      continue
    }
    // Rust backtrace location line: `             at ./src/orders.rs:42:13`
    const rustLoc = line.match(/^\s*at\s+([^\s:]+\.rs):(\d+)(?::(\d+))?\s*$/i)
    if (rustLoc) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      const loc = rustLoc[3] ? `${rustLoc[1]}:${rustLoc[2]}:${rustLoc[3]}` : `${rustLoc[1]}:${rustLoc[2]}`
      current.frames.push(buildFrame(pendingRustFunc || '<rust>', loc))
      pendingRustFunc = ''
      continue
    }
    // Python: `  File "/app/views.py", line 42, in handle_request`
    const pyFrame = line.match(/^\s*File "([^"]+)", line (\d+)(?:, in (.+))?$/)
    if (pyFrame) {
      pendingGoFunc = ''
      lastWasPythonFrame = true
      current = ensureGroup()
      current.frames.push(buildFrame(pyFrame[3] ?? '<module>', `${pyFrame[1]}:${pyFrame[2]}`))
      continue
    }
    // PHP: `#0 /var/www/app/Order.php(42): OrderService->charge()`
    const phpFrame = line.match(/^\s*#\d+\s+([^(\s]+)\((\d+)\):\s*(.+)$/)
    if (phpFrame) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(phpFrame[3] ?? '', `${phpFrame[1]}:${phpFrame[2]}`))
      continue
    }
    // Swift / Apple crash frame: `0   MyApp  0x0000000104a1b2c0 MyApp.OrderView.submit() + 120 (OrderView.swift:42)`
    const swiftFrame = line.match(/^\s*\d+\s+\S+\s+0x[0-9a-f]+\s+(.+?)(?:\s+\+\s+\d+)?\s+\(([^:()\s]+:\d+(?::\d+)?)\)\s*$/i)
    if (swiftFrame) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(swiftFrame[1] ?? '', swiftFrame[2] ?? ''))
      continue
    }
    // Go file line: `\t/app/main.go:42 +0x1a`
    const goFile = line.match(/^\s+([^\s:]+\.go):(\d+)(?:\s+\+0x[0-9a-f]+)?$/i)
    if (goFile) {
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(pendingGoFunc || '<go>', `${goFile[1]}:${goFile[2]}`))
      pendingGoFunc = ''
      continue
    }
    const atParen = line.match(/^\s*at\s+(.*?)\s+\((.+)\)\s*$/)
    if (atParen) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame(atParen[1] ?? '', atParen[2] ?? ''))
      continue
    }
    const atBare = line.match(/^\s*at\s+(.+?)\s*$/)
    if (atBare) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current = ensureGroup()
      current.frames.push(buildFrame('', atBare[1] ?? ''))
      continue
    }
    const firefox = line.match(/^\s*(.+?)@(.+?)\s*$/)
    if (firefox && current) {
      pendingGoFunc = ''
      lastWasPythonFrame = false
      current.frames.push(buildFrame(firefox[1] ?? '', firefox[2] ?? ''))
      continue
    }
    // Go function header line preceding `\t/path/file.go:42`
    if (/^[a-zA-Z0-9_./*-]+\([^)]*\)$/.test(line.trim())) {
      pendingGoFunc = line.trim()
      lastWasPythonFrame = false
      continue
    }
    // Python trailing exception line (`ValueError: bad input`) after frames
    if (lastWasPythonFrame && /^\s{4,}/.test(line)) {
      lastWasPythonFrame = false
      continue
    }
    lastWasPythonFrame = false
    if (current && current.frames.length > 0 && /^[A-Z][A-Za-z0-9_.]*(?:Error|Exception|Warning|Exit)\b/.test(line.trim())) {
      const idx = line.indexOf(': ')
      if (idx > 0) {
        current.type = line.slice(0, idx).trim()
        current.message = line.slice(idx + 2).trim()
      }
      else {
        current.type = line.trim()
      }
      continue
    }
    if (!current)
      current = pushHeader(line.trim(), false)
    else if (current.frames.length === 0)
      current.message = (current.message ? `${current.message} ` : '') + line.trim()
  }

  for (const group of groups) {
    group.appCount = group.frames.filter(f => f.isApp).length
    group.systemCount = group.frames.length - group.appCount
  }

  const firstGroup = groups[0]
  if (firstGroup && firstGroup.frames.length > 0) {
    const crashFrame = firstGroup.frames.find(f => f.isApp) ?? firstGroup.frames[0]
    if (crashFrame)
      crashFrame.isCrash = true
  }

  if (stackParseCache.size >= STACK_PARSE_CACHE_MAX) {
    const oldest = stackParseCache.keys().next().value
    if (oldest !== undefined)
      stackParseCache.delete(oldest)
  }
  stackParseCache.set(cacheKey, groups)
  return groups
}

/**
 * Collapse consecutive identical stack frames (e.g. recursive stack overflows)
 * into a single entry with `repeatCount`, keeping cause headers and crash frames intact.
 */
export function collapseRepeatedStackFrames<T extends {
  func: string
  file: string
  line: string | null
  col: string | null
  causeHeader?: string
  isCrash?: boolean
}>(frames: readonly T[]): Array<T & { repeatCount: number }> {
  const out: Array<T & { repeatCount: number }> = []
  for (const frame of frames) {
    const prev = out[out.length - 1]
    if (
      prev
      && !frame.causeHeader
      && !prev.isCrash
      && !frame.isCrash
      && prev.func === frame.func
      && prev.file === frame.file
      && prev.line === frame.line
      && prev.col === frame.col
    ) {
      prev.repeatCount += 1
      continue
    }
    out.push({ ...frame, repeatCount: 1 })
  }
  return out
}

export function topAppFrame(exceptions: ParsedStackException[]): ParsedStackFrame | null {
  for (const ex of exceptions) {
    const app = ex.frames.find(f => f.isApp)
    if (app)
      return app
  }
  return exceptions[0]?.frames[0] ?? null
}

function safeParseJson(raw: unknown): Record<string, unknown> | null {
  if (!raw)
    return null
  if (typeof raw === 'object' && !Array.isArray(raw))
    return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
    }
    catch {
      return null
    }
  }
  return null
}

const eventContextCache = new WeakMap<object, ParsedEventContext>()

export function extractEventContext(event: SharedIssueEvent | null | undefined): ParsedEventContext {
  if (!event) {
    return { tags: [], breadcrumbs: [], userRows: [], metaRows: [], sdkLabel: '' }
  }
  if (typeof event === 'object') {
    const cached = eventContextCache.get(event)
    if (cached)
      return cached
  }

  const meta = safeParseJson(event.metadata)
  const user = safeParseJson(event.userContext)

  const tags: Array<{ key: string, value: string }> = []
  const rawTags = meta?.tags
  if (rawTags && typeof rawTags === 'object' && !Array.isArray(rawTags)) {
    for (const [key, value] of Object.entries(rawTags as Record<string, unknown>)) {
      if (value != null && String(value).trim())
        tags.push({ key, value: String(value) })
    }
  }

  const breadcrumbs: ParsedBreadcrumb[] = []
  const rawCrumbs = meta?.breadcrumbs
  if (Array.isArray(rawCrumbs)) {
    for (const item of rawCrumbs.slice(-8)) {
      if (!item || typeof item !== 'object')
        continue
      const rec = item as Record<string, unknown>
      const msg = rec.message ? String(rec.message) : (rec.data ? JSON.stringify(rec.data) : '')
      const ts = rec.timestamp ? new Date(String(rec.timestamp)) : null
      const time = ts && !Number.isNaN(ts.getTime()) ? ts.toISOString().slice(11, 19) : ''
      breadcrumbs.push({
        category: String(rec.category || rec.type || 'event'),
        message: msg.slice(0, 180),
        level: String(rec.level || 'info'),
        time,
      })
    }
  }

  const userRows: Array<{ key: string, value: string }> = []
  if (user) {
    for (const [key, value] of Object.entries(user)) {
      if (value != null && String(value).trim())
        userRows.push({ key, value: typeof value === 'object' ? JSON.stringify(value) : String(value) })
    }
  }

  const sdkObj = meta?.sdk && typeof meta.sdk === 'object' ? meta.sdk as Record<string, unknown> : null
  const sdkLabel = sdkObj?.name ? `${String(sdkObj.name)}${sdkObj.version ? ` ${String(sdkObj.version)}` : ''}` : ''

  const metaRows: Array<{ label: string, value: string }> = []
  if (event.environment)
    metaRows.push({ label: 'Environment', value: event.environment })
  if (event.release)
    metaRows.push({ label: 'Release', value: event.release })
  if (event.url)
    metaRows.push({ label: 'URL', value: event.url })
  if (event.framework)
    metaRows.push({ label: 'Framework', value: event.framework })
  if (event.browser)
    metaRows.push({ label: 'Browser', value: event.browser })
  if (event.os)
    metaRows.push({ label: 'OS', value: event.os })
  if (sdkLabel)
    metaRows.push({ label: 'SDK', value: sdkLabel })

  const result: ParsedEventContext = { tags, breadcrumbs, userRows, metaRows, sdkLabel }
  if (typeof event === 'object')
    eventContextCache.set(event, result)
  return result
}

export function resolveLocalFramePath(file: string, localPath?: string): string {
  const clean = cleanFilePath(file)
  if (!clean)
    return ''
  if (clean.startsWith('/') || clean.startsWith('~/'))
    return clean
  const base = String(localPath || '').trim().replace(/\/+$/, '')
  return base ? `${base}/${clean}` : clean
}

export function buildEditorFileUrl(
  editor: PreferredEditor,
  filePath: string,
  line?: string | null,
  col?: string | null,
  localPath?: string,
): string {
  const resolved = resolveLocalFramePath(filePath, localPath)
  if (!resolved)
    return ''
  const suffix = line ? `:${line}${col ? `:${col}` : ''}` : ''
  if (editor === 'cursor')
    return `cursor://file/${resolved.replace(/^\/+/, '')}${suffix}`
  if (editor === 'zed')
    return `zed://file/${resolved.replace(/^\/+/, '')}${suffix}`
  if (editor === 'antigravity')
    return `antigravity://file/${resolved.replace(/^\/+/, '')}${suffix}`
  if (editor === 'windsurf')
    return `windsurf://file/${resolved.replace(/^\/+/, '')}${suffix}`
  if (editor === 'sublime')
    return `subl://open?url=file://${resolved}${line ? `&line=${line}` : ''}${col ? `&column=${col}` : ''}`
  if (editor === 'webstorm')
    return `webstorm://open?file=${encodeURIComponent(resolved)}${line ? `&line=${line}` : ''}`
  return `vscode://file/${resolved.replace(/^\/+/, '')}${suffix}`
}

export function buildAiFixPrompt(input: AiPromptInput): string {
  const { issue, event, projectName, projectSlug, localPath, issueUrl, sourceSnippet, blame } = input
  const stack = event?.stackTrace || ''
  const exceptions = parseStackTrace(stack, issue.errorType, event?.message || issue.title)
  const primary = topAppFrame(exceptions)
  const ctx = extractEventContext(event)

  const lines: string[] = [
    `Fix this production bug reported in BugHQ:`,
    '',
    `## Issue`,
    `- Title: ${issue.title}`,
    `- Type: ${issue.errorType || 'Error'}`,
    `- Level: ${(issue.level || 'error').toUpperCase()}`,
    `- Status: ${issue.status || 'unresolved'}`,
    `- Occurrences: ${issue.count} (last seen ${formatRelativeTime(issue.lastSeen)})`,
  ]

  if (projectName || projectSlug)
    lines.push(`- Project: ${projectName || projectSlug}${projectSlug && projectName && projectName !== projectSlug ? ` (${projectSlug})` : ''}`)
  if (localPath)
    lines.push(`- Local repo: ${localPath}`)
  if (issue.culprit)
    lines.push(`- Culprit: ${issue.culprit}`)
  if (primary?.file) {
    const loc = `${resolveLocalFramePath(primary.file, localPath)}${primary.line ? `:${primary.line}` : ''}`
    lines.push(`- Crashing frame: ${primary.func} at ${loc}`)
  }
  if (issueUrl)
    lines.push(`- BugHQ URL: ${issueUrl}`)

  if (blame?.shortHash) {
    lines.push(
      '',
      '## Suspect Commit (Exact Line Git Blame)',
      `- Commit: \`${blame.shortHash}\` by ${blame.author}${blame.relativeTime ? ` (${blame.relativeTime})` : ''}`,
      `- Summary: ${blame.summary}`,
    )
  }

  if (Array.isArray(input.recentCommits) && input.recentCommits.length > 0) {
    lines.push('', '## Recent Commits Touching This File')
    for (const c of input.recentCommits.slice(0, 5))
      lines.push(`- \`${c.shortHash}\` (${c.author}${c.relativeTime ? `, ${c.relativeTime}` : ''}): ${c.summary}`)
  }

  if (sourceSnippet && sourceSnippet.lines.length > 0) {
    const lang = sourceSnippet.language && sourceSnippet.language !== 'plain' ? sourceSnippet.language : ''
    const rendered = sourceSnippet.lines
      .map(ln => `${ln.isError ? '>' : ' '} ${String(ln.number).padStart(4, ' ')} | ${ln.text}`)
      .join('\n')
    lines.push(
      '',
      `## Crashing Source (${sourceSnippet.displayPath}:${sourceSnippet.line})`,
      `\`\`\`${lang}`,
      rendered,
      '```',
    )
  }

  if (ctx.metaRows.length > 0) {
    lines.push('', '## Latest Event Context')
    for (const row of ctx.metaRows)
      lines.push(`- ${row.label}: ${row.value}`)
  }

  if (ctx.tags.length > 0) {
    lines.push('', '## Tags')
    lines.push(ctx.tags.map(t => `- ${t.key}: ${t.value}`).join('\n'))
  }

  if (ctx.breadcrumbs.length > 0) {
    lines.push('', '## Recent Breadcrumbs')
    for (const crumb of ctx.breadcrumbs)
      lines.push(`- [${crumb.time || crumb.level}] ${crumb.category}: ${crumb.message}`)
  }

  if (stack) {
    lines.push('', '## Stack Trace', '```', stack.slice(0, 6000), '```')
  }

  lines.push(
    '',
    '## Instructions',
    '1. Inspect the crashing frame and surrounding call sites to confirm the root cause.',
    '2. Implement the narrowest, safest fix without unrelated refactors.',
    '3. Add or update a focused regression test covering this failure mode.',
    '4. Run the relevant tests and report the root cause and verification results.',
  )

  return lines.join('\n')
}

function shellEscapeSingle(value: string): string {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

const REDACTED_HEADER_RE = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-csrf-token)$/i

/**
 * Build a safe, copy-pasteable `curl` replay command from an event's captured
 * URL and optional HTTP request context (always redacting auth/cookie headers).
 */
export function buildCurlReplayCommand(event: SharedIssueEvent | null | undefined): string {
  if (!event)
    return ''
  const meta = safeParseJson(event.metadata)
  const contexts = meta?.contexts && typeof meta.contexts === 'object' ? meta.contexts as Record<string, unknown> : null
  const reqCtx = contexts?.request && typeof contexts.request === 'object'
    ? contexts.request as Record<string, unknown>
    : (meta?.request && typeof meta.request === 'object' ? meta.request as Record<string, unknown> : null)

  const rawUrl = String(reqCtx?.url || event.url || '').trim()
  if (!/^https?:\/\//i.test(rawUrl))
    return ''

  const method = String(reqCtx?.method || 'GET').trim().toUpperCase() || 'GET'
  const parts: string[] = ['curl']
  if (method !== 'GET')
    parts.push('-X', method)

  const rawHeaders = reqCtx?.headers
  if (rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
    for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (!k || v == null)
        continue
      const val = REDACTED_HEADER_RE.test(k) ? '<redacted>' : String(v)
      parts.push('-H', shellEscapeSingle(`${k}: ${val}`))
    }
  }

  const rawBody = reqCtx?.data ?? reqCtx?.body
  if (rawBody != null && method !== 'GET' && method !== 'HEAD') {
    const serialized = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody)
    if (serialized)
      parts.push('--data-raw', shellEscapeSingle(serialized.slice(0, 2000)))
  }

  parts.push(shellEscapeSingle(rawUrl))
  return parts.join(' ')
}

/**
 * Build a concise Markdown bug report suitable for GitHub Issues, Linear, or Slack.
 */
export function buildMarkdownBugReport(input: AiPromptInput): string {
  const { issue, event, projectName, projectSlug, issueUrl, blame } = input
  const stack = event?.stackTrace || ''
  const lines: string[] = [
    `### ${issue.errorType || 'Error'}: ${issue.title}`,
    '',
    `| Field | Value |`,
    `| --- | --- |`,
    `| Project | ${projectName || projectSlug || '-'} |`,
    `| Level | ${(issue.level || 'error').toUpperCase()} |`,
    `| Status | ${issue.status || 'unresolved'} |`,
    `| Occurrences | ${issue.count} |`,
    `| Culprit | \`${issue.culprit || '-'}\` |`,
  ]
  if (event?.environment)
    lines.push(`| Environment | ${event.environment} |`)
  if (event?.release)
    lines.push(`| Release | \`${event.release}\` |`)
  if (blame?.shortHash)
    lines.push(`| Suspect Commit | \`${blame.shortHash}\` (${blame.author}): ${blame.summary} |`)
  if (issueUrl)
    lines.push(`| BugHQ | ${issueUrl} |`)
  if (stack)
    lines.push('', '```', stack.split('\n').slice(0, 25).join('\n'), '```')
  return lines.join('\n')
}

export interface IssueVelocityBadge {
  kind: 'spike' | 'new' | 'steady'
  label: string
  color: string
  softBg: string
  eventsPerHour: number
}

/**
 * Compute an issue's burn rate and classify active spikes or newly introduced
 * issues so triage lists surface urgent regressions immediately.
 */
export function detectIssueVelocity(
  issue: Pick<SharedIssue, 'count' | 'firstSeen' | 'lastSeen' | 'status'>,
  nowMs = Date.now(),
): IssueVelocityBadge | null {
  if (issue.status === 'resolved' || issue.status === 'ignored')
    return null
  const count = Math.max(0, Number(issue.count) || 0)
  const firstMs = issue.firstSeen ? Date.parse(issue.firstSeen) : Number.NaN
  const lastMs = issue.lastSeen ? Date.parse(issue.lastSeen) : Number.NaN
  const lastAgeHours = Number.isFinite(lastMs) ? Math.max(0, (nowMs - lastMs) / 3_600_000) : Number.POSITIVE_INFINITY
  const firstAgeHours = Number.isFinite(firstMs) ? Math.max(0, (nowMs - firstMs) / 3_600_000) : Number.POSITIVE_INFINITY
  const spanHours = (Number.isFinite(firstMs) && Number.isFinite(lastMs))
    ? Math.max(0.25, (lastMs - firstMs) / 3_600_000)
    : Math.max(0.25, firstAgeHours)
  const eventsPerHour = Number.isFinite(spanHours) && spanHours > 0 ? count / spanHours : count

  if (count >= 25 && lastAgeHours <= 24 && eventsPerHour >= 5) {
    return {
      kind: 'spike',
      label: `SPIKE · ${formatCount(Math.round(eventsPerHour))}/h`,
      color: '#D7585E',
      softBg: '#D7585E24',
      eventsPerHour,
    }
  }
  if (firstAgeHours <= 24 && count >= 1) {
    return {
      kind: 'new',
      label: 'NEW',
      color: '#2563eb',
      softBg: '#2563eb20',
      eventsPerHour,
    }
  }
  return null
}

/** Summarize affected releases across loaded issue occurrences, sorted by count. */
export function extractReleaseBreakdown(events: SharedIssueEvent[]): Array<{ label: string, count: number }> {
  const counts = new Map<string, number>()
  for (const ev of events) {
    const rel = String(ev?.release || '').trim()
    if (!rel)
      continue
    counts.set(rel, (counts.get(rel) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
}

/** Summarize affected environments across loaded issue occurrences, sorted by count. */
export function extractEnvironmentBreakdown(events: SharedIssueEvent[]): Array<{ label: string, count: number }> {
  const counts = new Map<string, number>()
  for (const ev of events) {
    const env = String(ev?.environment || '').trim()
    if (!env)
      continue
    counts.set(env, (counts.get(env) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
}

/**
 * Build a concise Markdown triage digest of the currently filtered issues for
 * standups, Slack, Linear, or AI triage sessions.
 */
export function buildIssuesDigestMarkdown(
  issues: SharedIssue[],
  options: { projectName?: string, baseUrl?: string, filterLabel?: string } = {},
): string {
  const title = options.projectName ? `BugHQ Triage Digest (${options.projectName})` : 'BugHQ Triage Digest'
  const totalEvents = issues.reduce((sum, item) => sum + (Number(item.count) || 0), 0)
  const lines: string[] = [
    `## ${title}`,
    '',
    `- **Issues:** ${issues.length}${options.filterLabel ? ` (${options.filterLabel})` : ''}`,
    `- **Total Events:** ${formatCount(totalEvents)}`,
    '',
  ]

  if (issues.length === 0) {
    lines.push('_No matching issues._')
    return lines.join('\n')
  }

  lines.push('| Level | Issue | Events | Status | Last Seen |')
  lines.push('| --- | --- | ---: | --- | --- |')
  const base = options.baseUrl ? options.baseUrl.replace(/\/+$/, '') : ''
  for (const item of issues.slice(0, 30)) {
    const vel = detectIssueVelocity(item)
    const cleanTitle = String(item.title || 'Untitled').replace(/\|/g, '\\|').slice(0, 96)
    const link = base ? `[${cleanTitle}](${base}/issue/${encodeURIComponent(item.id)})` : cleanTitle
    const tag = vel ? ` [${vel.kind.toUpperCase()}]` : ''
    lines.push(`| ${(item.level || 'error').toUpperCase()} | ${link}${tag} | ${formatCount(item.count)} | ${item.status || 'unresolved'} | ${formatRelativeTime(item.lastSeen)} |`)
  }
  if (issues.length > 30)
    lines.push('', `_...and ${issues.length - 30} more issues._`)
  return lines.join('\n')
}

/** Compute raw events/hour burn rate for velocity sorting across triage lists. */
export function computeIssueBurnRate(
  issue: Pick<SharedIssue, 'count' | 'firstSeen' | 'lastSeen' | 'status'>,
  nowMs = Date.now(),
): number {
  if (issue.status === 'resolved' || issue.status === 'ignored')
    return 0
  const count = Math.max(0, Number(issue.count) || 0)
  if (count <= 0)
    return 0
  const firstMs = issue.firstSeen ? Date.parse(issue.firstSeen) : Number.NaN
  const lastMs = issue.lastSeen ? Date.parse(issue.lastSeen) : Number.NaN
  const lastAgeHours = Number.isFinite(lastMs) ? Math.max(0, (nowMs - lastMs) / 3_600_000) : 72
  const spanHours = (Number.isFinite(firstMs) && Number.isFinite(lastMs))
    ? Math.max(0.25, (lastMs - firstMs) / 3_600_000)
    : Math.max(0.25, lastAgeHours)
  const rawRate = count / spanHours
  // Decay stale issues so actively burning issues always float above old ones
  const recencyWeight = lastAgeHours <= 6 ? 1.5 : (lastAgeHours <= 24 ? 1.0 : (lastAgeHours <= 72 ? 0.5 : 0.15))
  return rawRate * recencyWeight
}

export function sortIssues<T extends Pick<SharedIssue, 'count' | 'firstSeen' | 'lastSeen' | 'status'>>(
  list: T[],
  mode: IssueSortMode,
  nowMs = Date.now(),
): T[] {
  // Decided once, outside the comparator: see the note in native/issue-filters.ts.
  const byCount = mode === 'count'
  const byVelocity = mode === 'velocity'
  return [...list].sort((a, b) => {
    if (byCount)
      return (b.count || 0) - (a.count || 0)
    if (byVelocity) {
      const diff = computeIssueBurnRate(b, nowMs) - computeIssueBurnRate(a, nowMs)
      if (Math.abs(diff) > 0.001)
        return diff
      return (b.count || 0) - (a.count || 0)
    }
    return String(b.lastSeen || '').localeCompare(String(a.lastSeen || ''))
  })
}

export interface CrashingFileHotspot {
  file: string
  base: string
  line: string | null
  events: number
  issues: number
  pct: number
  sharePct: number
}

/** Extract top crashing source files from issue culprits so Hotspots can jump straight to code. */
export function extractTopCrashingFiles(issues: SharedIssue[], limit = 8): CrashingFileHotspot[] {
  const map = new Map<string, { file: string, base: string, line: string | null, events: number, issues: number }>()
  let totalEvents = 0
  for (const item of issues) {
    totalEvents += Math.max(0, Number(item.count) || 0)
    const raw = String(item.culprit || '').trim()
    if (!raw)
      continue
    const paren = raw.match(/\(([^()]+?\.[a-zA-Z0-9]{1,6}(?::\d+(?::\d+)?)?)\)/)
    const direct = raw.match(/([~./a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,6})(?::(\d+))?/)
    const loc = paren?.[1] ?? (direct ? `${direct[1]}${direct[2] ? `:${direct[2]}` : ''}` : '')
    if (!loc)
      continue
    const lineMatch = loc.match(/^(.*?):(\d+)(?::\d+)?$/)
    const file = (lineMatch ? lineMatch[1] : loc) ?? ''
    const line = lineMatch?.[2] ?? null
    if (!file || !file.includes('.'))
      continue
    const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
    const base = slash >= 0 ? file.slice(slash + 1) : file
    const entry = map.get(file) ?? { file, base, line, events: 0, issues: 0 }
    entry.events += Math.max(0, Number(item.count) || 0)
    entry.issues += 1
    if (!entry.line && line)
      entry.line = line
    map.set(file, entry)
  }
  const list = [...map.values()].sort((a, b) => b.events - a.events).slice(0, limit)
  const max = Math.max(1, list[0]?.events ?? 1)
  const denom = Math.max(1, totalEvents)
  return list.map(row => ({
    ...row,
    pct: Math.max(8, Math.round((row.events / max) * 100)),
    sharePct: Math.max(1, Math.round((row.events / denom) * 100)),
  }))
}

export function formatCodeSnippetCopyText(snippet: AiPromptSourceSnippet): string {
  const header = `// ${snippet.displayPath}:${snippet.line}`
  const body = snippet.lines
    .map(ln => `${ln.isError ? '>' : ' '} ${String(ln.number).padStart(4, ' ')} | ${ln.text}`)
    .join('\n')
  return `${header}\n${body}`
}

export function buildAiConsensusApplyPrompt(input: {
  issueTitle: string
  projectName?: string
  localPath?: string
  consensusSummary: string
  turns: Array<{ providerLabel: string, role: string, verdict?: string | null, summary?: string, content: string }>
}): string {
  const lines: string[] = [
    `Implement the multi-AI council's agreed fix for this BugHQ issue:`,
    '',
    `## Issue`,
    `- Title: ${input.issueTitle}`,
    ...(input.projectName ? [`- Project: ${input.projectName}`] : []),
    ...(input.localPath ? [`- Local repo: ${input.localPath}`] : []),
    '',
    `## Team Consensus Plan`,
    input.consensusSummary.trim() || '_See team notes below._',
  ]
  const peerNotes = input.turns.filter(t => t.role === 'review' && t.content.trim())
  if (peerNotes.length > 0) {
    lines.push('', '## Peer Reviewer Verdicts & Guardrails')
    for (const note of peerNotes) {
      const verdictTag = note.verdict ? ` [${note.verdict.toUpperCase()}]` : ''
      lines.push(`- **${note.providerLabel}${verdictTag}**: ${note.summary || note.content.slice(0, 280)}`)
    }
  }
  lines.push(
    '',
    '## Execution Instructions',
    '1. Apply the minimal agreed fix cleanly without unrelated refactors.',
    '2. Add or update the focused regression test agreed upon by the council.',
    '3. Run the relevant test suite and confirm everything passes cleanly.',
  )
  return lines.join('\n')
}

export function formatAiCliName(tool: AiCliTool): string {
  if (tool === 'agy')
    return 'Neon'
  if (tool === 'codex')
    return 'Codex'
  return 'Claude'
}

export function buildAiReviewPrompt(
  input: AiPromptInput & {
    fixer: AiCliTool
    reviewer: AiCliTool
    handoffSummary?: string
  },
): string {
  const { issue, event, projectName, projectSlug, localPath, issueUrl, sourceSnippet, blame, fixer, reviewer, handoffSummary } = input
  const stack = event?.stackTrace || ''
  const exceptions = parseStackTrace(stack, issue.errorType, event?.message || issue.title)
  const primary = topAppFrame(exceptions)
  const lines: string[] = [
    `Peer review the proposed fix implemented by ${formatAiCliName(fixer)} for this BugHQ issue (acting as independent reviewer: ${formatAiCliName(reviewer)}):`,
    '',
    '## Original Issue',
    `- Title: ${issue.title}`,
    `- Type: ${issue.errorType || 'Error'} (${(issue.level || 'error').toUpperCase()})`,
    `- Occurrences: ${issue.count} (last seen ${formatRelativeTime(issue.lastSeen)})`,
    ...(projectName || projectSlug ? [`- Project: ${projectName || projectSlug}`] : []),
    ...(localPath ? [`- Local repo: ${localPath}`] : []),
    ...(primary?.file ? [`- Crashing frame: ${primary.func} at ${resolveLocalFramePath(primary.file, localPath)}${primary.line ? `:${primary.line}` : ''}`] : []),
    ...(issueUrl ? [`- BugHQ URL: ${issueUrl}`] : []),
  ]
  if (blame?.shortHash)
    lines.push(`- Suspect commit: \`${blame.shortHash}\` (${blame.author}): ${blame.summary}`)
  if (handoffSummary?.trim())
    lines.push('', `## ${formatAiCliName(fixer)} Handoff Summary`, handoffSummary.trim())
  if (sourceSnippet && sourceSnippet.lines.length > 0) {
    const lang = sourceSnippet.language && sourceSnippet.language !== 'plain' ? sourceSnippet.language : ''
    lines.push(
      '',
      `## Original Source (${sourceSnippet.displayPath}:${sourceSnippet.line})`,
      `\`\`\`${lang}`,
      ...sourceSnippet.lines.map(ln => `${ln.isError ? '>' : ' '} ${String(ln.number).padStart(4, ' ')} | ${ln.text}`),
      '```',
    )
  }
  lines.push(
    '',
    '## Review Checklist',
    '1. Run `git diff` (and `git status`) to inspect the actual changes.',
    '2. Verify the fix eliminates the root cause (not just masking the symptom or swallowing the error).',
    '3. Check for edge cases, type safety, concurrency/resource leaks, and unintended side effects.',
    '4. Confirm a targeted regression test exists and passes.',
    '5. Respond with a strict structured verdict:',
    '   - `VERDICT: PASS` or `VERDICT: NEEDS_CHANGES`',
    '   - Concrete findings (file:line) and exact minimal follow-up changes if needed.',
  )
  return lines.join('\n')
}

export function buildAiConsensusHandoffPrompt(
  input: AiPromptInput & {
    fixer: AiCliTool
    reviewer: AiCliTool
    model?: AntigravityNeonModel
  },
): string {
  const base = buildAiFixPrompt(input)
  const fixerName = formatAiCliName(input.fixer)
  const reviewerName = formatAiCliName(input.reviewer)
  const reviewCli = input.reviewer === 'agy'
    ? `agy --model ${isAntigravityNeonModel(input.model) ? input.model : DEFAULT_ANTIGRAVITY_MODEL}`
    : input.reviewer
  return [
    base,
    '',
    `## Multi-Provider Cross-Check Protocol (${fixerName} → ${reviewerName})`,
    `1. As ${fixerName}, implement the minimal root-cause fix and add a focused regression test.`,
    '2. Run the relevant tests and confirm they pass.',
    '3. End with a concise **Handoff Summary** block listing:',
    '   - Root cause',
    '   - Files modified',
    '   - Test command & pass/fail result',
    '   - Any remaining risk or assumption',
    `4. Hand off to ${reviewerName} (\`${reviewCli}\`) to independently review \`git diff\` against this summary and return \`VERDICT: PASS\` or \`VERDICT: NEEDS_CHANGES\`.`,
  ].join('\n')
}

export function buildAiCliCommand(
  tool: AiCliTool,
  input: AiPromptInput,
  model?: AntigravityNeonModel,
): string {
  const stack = input.event?.stackTrace || ''
  const exceptions = parseStackTrace(stack, input.issue.errorType, input.event?.message || input.issue.title)
  const primary = topAppFrame(exceptions)
  const where = primary?.file
    ? `${primary.file}${primary.line ? `:${primary.line}` : ''} in ${primary.func}`
    : (input.issue.culprit || input.issue.errorType)

  const compact = [
    `Fix BugHQ issue ${input.issue.id}: ${input.issue.title}`,
    `Culprit: ${where}`,
    input.event?.environment ? `Env: ${input.event.environment}` : '',
    stack ? `Top frames:\n${stack.split('\n').slice(0, 8).join('\n')}` : '',
    `Find the root cause, apply a minimal safe fix, and add a regression test.`,
  ].filter(Boolean).join('\n')

  const escaped = compact.replace(/'/g, `'\\''`)
  const cdPrefix = input.localPath ? `cd ${input.localPath} && ` : ''
  if (tool === 'codex')
    return `${cdPrefix}codex '${escaped}'`
  if (tool === 'agy') {
    const neonModel = isAntigravityNeonModel(model) ? model : DEFAULT_ANTIGRAVITY_MODEL
    return `${cdPrefix}agy --model ${neonModel} '${escaped}'`
  }
  return `${cdPrefix}claude '${escaped}'`
}
