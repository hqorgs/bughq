import { chmodSync, existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { detectCodeLanguage, tokenizeCodeSnippet, tokenizeDiffLines } from '../../resources/functions/bughq-highlight'
import type { HighlightedCodeLine, HighlightedDiffLine, HighlightLanguage } from '../../resources/functions/bughq-highlight'
import {
  DEFAULT_ANTIGRAVITY_MODEL,
  isAntigravityNeonModel,
  isPreferredEditor,
} from '../../resources/functions/bughq-issues'
import type { AiCliTool, AntigravityNeonModel, PreferredEditor } from '../../resources/functions/bughq-issues'
import { detectAiProviderModes } from './ai-council'
import type { AiProviderMode } from './ai-council'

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

export interface LocalSourceSnippet {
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

export interface LocalCommitDiff {
  hash: string
  shortHash: string
  author: string
  summary: string
  relativeTime: string
  displayPath: string
  lines: HighlightedDiffLine[]
}

export interface LocalDesktopCapabilities {
  editors: PreferredEditor[]
  aiClis: AiCliTool[]
  antigravityApp: boolean
  geminiCli?: boolean
  geminiApiConfigured?: boolean
  providerModes?: Record<AiCliTool, AiProviderMode>
  terminal: 'ghostty' | 'warp' | 'iterm' | 'terminal'
  homeDir: string
  tzOffsetMinutes: number
}

const MAX_SNIPPET_FILE_BYTES = 512 * 1024
const SENSITIVE_FILE_RE = /(?:^|\/)(?:\.env(?:\..*)?|id_rsa|id_ed25519|\.npmrc|\.netrc|credentials\.json)$/i
const SNIPPET_CACHE_MAX = 64
const SNIPPET_GIT_TTL_MS = 30_000
const COMMIT_DIFF_CACHE_MAX = 32
const CAPABILITIES_TTL_MS = 60_000
const GIT_BRANCH_CACHE_MAX = 48

const snippetCache = new Map<string, { mtimeMs: number, cachedAt: number, value: LocalSourceSnippet }>()
const commitDiffCache = new Map<string, LocalCommitDiff>()
const gitBranchCache = new Map<string, { branch: string, at: number }>()
let capabilitiesCache: { value: LocalDesktopCapabilities, at: number } | null = null

function touchMapLru<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key))
    map.delete(key)
  else if (map.size >= maxSize) {
    const oldest = map.keys().next().value
    if (oldest !== undefined)
      map.delete(oldest)
  }
  map.set(key, value)
}

/**
 * Run a read-only git command, stopped after `timeoutMs`. It takes no locks:
 * one stopped while holding `index.lock` would block the user's next commit.
 */
async function runGitCommandAsync(args: string[], timeoutMs: number): Promise<string | null> {
  if (typeof Bun === 'undefined' || typeof Bun.spawn !== 'function')
    return null
  let proc: ReturnType<typeof Bun.spawn> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    proc = Bun.spawn(['git', '--no-optional-locks', ...args], { stdout: 'pipe', stderr: 'ignore' })
    let timedOut = false
    const exitPromise = proc.exited
    const timeoutPromise = new Promise<number>((resolveTimeout) => {
      timer = setTimeout(() => {
        timedOut = true
        try { proc?.kill('SIGKILL') } catch {}
        resolveTimeout(-1)
      }, timeoutMs)
    })
    const code = await Promise.race([exitPromise, timeoutPromise])
    if (timedOut || code !== 0 || !proc.stdout || typeof proc.stdout === 'number')
      return null
    return await new Response(proc.stdout).text()
  }
  catch {
    try { proc?.kill('SIGKILL') } catch {}
    return null
  }
  finally {
    if (timer !== undefined)
      clearTimeout(timer)
  }
}

function parseBlamePorcelain(text: string): LocalSourceBlame | null {
  const trimmed = text.trim()
  if (!trimmed)
    return null
  const lines = trimmed.split('\n')
  const first = lines[0]?.split(/\s+/)[0] ?? ''
  if (!/^[0-9a-f]{7,40}$/i.test(first))
    return null
  if (/^0+$/.test(first)) {
    return {
      hash: first,
      shortHash: 'local',
      author: 'Working tree',
      summary: 'Uncommitted local change',
      relativeTime: 'now',
    }
  }
  let author = ''
  let summary = ''
  let authorTime = 0
  for (const row of lines.slice(1)) {
    if (row.startsWith('author '))
      author = row.slice('author '.length).trim()
    else if (row.startsWith('summary '))
      summary = row.slice('summary '.length).trim()
    else if (row.startsWith('author-time '))
      authorTime = Number(row.slice('author-time '.length).trim()) || 0
  }
  return {
    hash: first,
    shortHash: first.slice(0, 7),
    author: author || 'Unknown',
    summary: summary || 'Commit',
    relativeTime: formatUnixRelative(authorTime),
  }
}

function parseRecentCommitsOutput(text: string): LocalSourceBlame[] {
  const trimmed = text.trim()
  if (!trimmed)
    return []
  const out: LocalSourceBlame[] = []
  for (const line of trimmed.split('\n')) {
    const [hash, author, atRaw, summary] = line.split('\0')
    if (!hash || !/^[0-9a-f]{7,40}$/i.test(hash))
      continue
    out.push({
      hash,
      shortHash: hash.slice(0, 7),
      author: (author || 'Unknown').trim(),
      summary: (summary || 'Commit').trim(),
      relativeTime: formatUnixRelative(Number(atRaw) || 0),
    })
  }
  return out
}

function expandHome(input: string): string {
  const trimmed = String(input || '').trim()
  if (!trimmed)
    return ''
  if (trimmed === '~')
    return homedir()
  if (trimmed.startsWith('~/'))
    return join(homedir(), trimmed.slice(2))
  return resolve(trimmed)
}

function toDisplayPath(absPath: string): string {
  const home = homedir()
  if (absPath === home)
    return '~'
  if (absPath.startsWith(`${home}/`))
    return `~${absPath.slice(home.length)}`
  return absPath
}

function normalizeRoots(roots: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of roots) {
    const expanded = expandHome(raw)
    if (!expanded || !existsSync(expanded))
      continue
    try {
      const real = realpathSync(expanded)
      if (!seen.has(real)) {
        seen.add(real)
        out.push(real)
      }
    }
    catch {}
  }
  return out
}

function isWithinAllowedRoots(realPath: string, allowedRoots: string[]): boolean {
  for (const root of allowedRoots) {
    if (realPath === root || realPath.startsWith(`${root}/`))
      return true
  }
  return false
}

function cleanInputFile(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^webpack-internal:\/\/\//, '')
    .replace(/^webpack:\/\/\/?(_N_E\/)?/, '')
    .replace(/^file:\/\//, '')
    .replace(/[?#].*$/, '')
    .replace(/^\.\//, '')
}

/**
 * Safely resolve a stack frame file path to an existing local file inside
 * one of the allowed project roots (expanding `~/` and matching suffix segments
 * for containerized/deployed paths like `/srv/app/app/Actions/Order.ts`).
 */
export function resolveLocalSourceFile(
  rawFile: string,
  localPath?: string,
  allowedRootsInput: string[] = [],
): string | null {
  const cleaned = cleanInputFile(rawFile)
  if (!cleaned || cleaned.includes('\0') || cleaned.split('/').includes('..'))
    return null
  if (SENSITIVE_FILE_RE.test(cleaned))
    return null

  const roots = normalizeRoots([
    ...(localPath ? [localPath] : []),
    ...allowedRootsInput,
  ])
  if (roots.length === 0)
    return null

  const candidates: string[] = []
  if (cleaned.startsWith('~/') || cleaned.startsWith('/')) {
    candidates.push(expandHome(cleaned))
  }
  const projectRoot = localPath ? expandHome(localPath) : ''
  if (projectRoot && !cleaned.startsWith('/')) {
    candidates.push(join(projectRoot, cleaned))
  }
  // Suffix matching for server/container paths (e.g. /srv/bughq/app/Actions/X.ts -> <localPath>/app/Actions/X.ts)
  if (projectRoot && cleaned.startsWith('/')) {
    const parts = cleaned.split('/').filter(Boolean)
    for (let i = 1; i < parts.length; i++) {
      candidates.push(join(projectRoot, ...parts.slice(i)))
    }
  }
  // Also try joining relative paths against each allowed root
  if (!cleaned.startsWith('/') && !cleaned.startsWith('~/')) {
    for (const root of roots)
      candidates.push(join(root, cleaned))
  }

  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate))
      continue
    try {
      const real = realpathSync(candidate)
      if (SENSITIVE_FILE_RE.test(real))
        continue
      if (!isWithinAllowedRoots(real, roots))
        continue
      const st = statSync(real)
      if (!st.isFile() || st.size > MAX_SNIPPET_FILE_BYTES)
        continue
      return real
    }
    catch {}
  }

  return null
}

function formatUnixRelative(unixSec: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0)
    return ''
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec)
  if (diff < 60)
    return 'just now'
  if (diff < 3600)
    return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400)
    return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 30)
    return `${Math.floor(diff / 86400)}d ago`
  return new Date(unixSec * 1000).toISOString().slice(0, 10)
}

/**
 * Read exact-line git blame ("suspect commit") for a resolved local source file.
 * Fast (~15ms), read-only, bounded to 350ms, and non-fatal outside git repos.
 */
export function readGitBlameLine(resolvedPath: string, line: number): LocalSourceBlame | null {
  try {
    const target = Math.max(1, Math.floor(Number(line) || 1))
    const res = Bun.spawnSync(
      ['git', '-C', dirname(resolvedPath), 'blame', '-L', `${target},${target}`, '--porcelain', '--', basename(resolvedPath)],
      { stdout: 'pipe', stderr: 'ignore', timeout: 350 },
    )
    if (res.exitCode !== 0)
      return null
    return parseBlamePorcelain(new TextDecoder().decode(res.stdout))
  }
  catch {
    return null
  }
}

export function readLocalSourceSnippet(input: {
  file: string
  line: number
  localPath?: string
  contextLines?: number
  allowedRoots?: string[]
}): LocalSourceSnippet | null {
  const targetLine = Math.max(1, Math.floor(Number(input.line) || 1))
  const context = Math.min(12, Math.max(2, Math.floor(Number(input.contextLines) || 5)))
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return null

  try {
    const mtimeMs = statSync(resolvedPath).mtimeMs
    const cacheKey = `${resolvedPath}|${targetLine}|${context}`
    const cached = snippetCache.get(cacheKey)
    if (cached && cached.mtimeMs === mtimeMs && Date.now() - cached.cachedAt < SNIPPET_GIT_TTL_MS) {
      touchMapLru(snippetCache, cacheKey, cached, SNIPPET_CACHE_MAX)
      return cached.value
    }

    const content = readFileSync(resolvedPath, 'utf8')
    const allLines = content.split(/\r?\n/)
    if (allLines.length === 0)
      return null
    const clampedLine = Math.min(targetLine, allLines.length)
    const startIdx = Math.max(0, clampedLine - 1 - context)
    const endIdx = Math.min(allLines.length, clampedLine + context)
    const slice = allLines.slice(startIdx, endIdx).join('\n')
    const language = detectCodeLanguage(resolvedPath)
    const blame = readGitBlameLine(resolvedPath, clampedLine)
    const git = readGitFileContext(resolvedPath)
    const recentCommits = readGitFileRecentCommits(resolvedPath, 3)
    const result: LocalSourceSnippet = {
      resolvedPath,
      displayPath: toDisplayPath(resolvedPath),
      language,
      line: clampedLine,
      startLine: startIdx + 1,
      lines: tokenizeCodeSnippet(slice, language, startIdx + 1, clampedLine),
      ...(blame ? { blame } : {}),
      ...(git ? { git } : {}),
      ...(recentCommits.length > 0 ? { recentCommits } : {}),
    }
    touchMapLru(snippetCache, cacheKey, { mtimeMs, cachedAt: Date.now(), value: result }, SNIPPET_CACHE_MAX)
    return result
  }
  catch {
    return null
  }
}

/**
 * Async variant for the local desktop HTTP agent: checks the mtime-validated
 * snippet cache first and runs git blame/branch/status/log in parallel on a miss
 * so the agent never blocks sequentially on four git subprocesses.
 */
export async function readLocalSourceSnippetAsync(input: {
  file: string
  line: number
  localPath?: string
  contextLines?: number
  allowedRoots?: string[]
}): Promise<LocalSourceSnippet | null> {
  const targetLine = Math.max(1, Math.floor(Number(input.line) || 1))
  const context = Math.min(12, Math.max(2, Math.floor(Number(input.contextLines) || 5)))
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return null

  try {
    const mtimeMs = statSync(resolvedPath).mtimeMs
    const cacheKey = `${resolvedPath}|${targetLine}|${context}`
    const cached = snippetCache.get(cacheKey)
    if (cached && cached.mtimeMs === mtimeMs && Date.now() - cached.cachedAt < SNIPPET_GIT_TTL_MS) {
      touchMapLru(snippetCache, cacheKey, cached, SNIPPET_CACHE_MAX)
      return cached.value
    }

    const content = readFileSync(resolvedPath, 'utf8')
    const allLines = content.split(/\r?\n/)
    if (allLines.length === 0)
      return null
    const clampedLine = Math.min(targetLine, allLines.length)
    const startIdx = Math.max(0, clampedLine - 1 - context)
    const endIdx = Math.min(allLines.length, clampedLine + context)
    const slice = allLines.slice(startIdx, endIdx).join('\n')
    const language = detectCodeLanguage(resolvedPath)
    const dir = dirname(resolvedPath)
    const fileBase = basename(resolvedPath)

    const cachedBranch = gitBranchCache.get(dir)
    const hasFreshBranch = Boolean(cachedBranch && Date.now() - cachedBranch.at < SNIPPET_GIT_TTL_MS)

    const [blameRaw, branchRaw, statusRaw, logRaw] = await Promise.all([
      runGitCommandAsync(['-C', dir, 'blame', '-L', `${clampedLine},${clampedLine}`, '--porcelain', '--', fileBase], 750),
      hasFreshBranch
        ? Promise.resolve(cachedBranch!.branch)
        : runGitCommandAsync(['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'], 250),
      runGitCommandAsync(['-C', dir, 'status', '--porcelain', '--', fileBase], 250),
      runGitCommandAsync(['-C', dir, 'log', '-n', '3', '--format=%H%x00%an%x00%at%x00%s', '--', fileBase], 250),
    ])

    const blame = blameRaw ? parseBlamePorcelain(blameRaw) : null
    const branch = branchRaw ? branchRaw.trim() : ''
    if (!hasFreshBranch && branchRaw !== null)
      touchMapLru(gitBranchCache, dir, { branch, at: Date.now() }, GIT_BRANCH_CACHE_MAX)
    const git: LocalSourceGitContext | null = branch
      ? { branch, dirty: Boolean(statusRaw && statusRaw.trim().length > 0) }
      : null
    const recentCommits = logRaw ? parseRecentCommitsOutput(logRaw) : []

    const result: LocalSourceSnippet = {
      resolvedPath,
      displayPath: toDisplayPath(resolvedPath),
      language,
      line: clampedLine,
      startLine: startIdx + 1,
      lines: tokenizeCodeSnippet(slice, language, startIdx + 1, clampedLine),
      ...(blame ? { blame } : {}),
      ...(git ? { git } : {}),
      ...(recentCommits.length > 0 ? { recentCommits } : {}),
    }
    touchMapLru(snippetCache, cacheKey, { mtimeMs, cachedAt: Date.now(), value: result }, SNIPPET_CACHE_MAX)
    return result
  }
  catch {
    return null
  }
}

/**
 * Read current git branch and whether the resolved source file has uncommitted
 * local modifications (fast, read-only, bounded to 250ms).
 */
export function readGitFileContext(resolvedPath: string): LocalSourceGitContext | null {
  try {
    const dir = dirname(resolvedPath)
    const branchRes = Bun.spawnSync(
      ['git', '-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'],
      { stdout: 'pipe', stderr: 'ignore', timeout: 250 },
    )
    if (branchRes.exitCode !== 0)
      return null
    const branch = new TextDecoder().decode(branchRes.stdout).trim()
    if (!branch)
      return null
    const statusRes = Bun.spawnSync(
      ['git', '--no-optional-locks', '-C', dir, 'status', '--porcelain', '--', basename(resolvedPath)],
      { stdout: 'pipe', stderr: 'ignore', timeout: 250 },
    )
    const dirty = statusRes.exitCode === 0 && new TextDecoder().decode(statusRes.stdout).trim().length > 0
    return { branch, dirty }
  }
  catch {
    return null
  }
}

/**
 * Read the most recent git commits touching a resolved source file (fast,
 * read-only, bounded to 250ms) so AI prompts have immediate commit history.
 */
export function readGitFileRecentCommits(resolvedPath: string, limit = 3): LocalSourceBlame[] {
  try {
    const count = Math.max(1, Math.min(8, Math.floor(Number(limit) || 3)))
    const res = Bun.spawnSync(
      ['git', '-C', dirname(resolvedPath), 'log', '-n', String(count), '--format=%H%x00%an%x00%at%x00%s', '--', basename(resolvedPath)],
      { stdout: 'pipe', stderr: 'ignore', timeout: 250 },
    )
    if (res.exitCode !== 0)
      return []
    return parseRecentCommitsOutput(new TextDecoder().decode(res.stdout))
  }
  catch {
    return []
  }
}

/**
 * Read a bounded unified diff for a specific suspect commit touching a local
 * source file so BugStackTrace can preview the exact change inline.
 */
export function readGitCommitDiff(input: {
  file: string
  hash: string
  localPath?: string
  allowedRoots?: string[]
  maxLines?: number
}): LocalCommitDiff | null {
  const hash = String(input.hash || '').trim()
  if (!/^[0-9a-f]{7,40}$/i.test(hash))
    return null
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return null
  const boundedLines = Math.min(120, Math.max(20, Number(input.maxLines) || 80))
  const cacheKey = `${resolvedPath}|${hash}|${boundedLines}`
  const cached = commitDiffCache.get(cacheKey)
  if (cached) {
    touchMapLru(commitDiffCache, cacheKey, cached, COMMIT_DIFF_CACHE_MAX)
    return cached
  }
  try {
    const dir = dirname(resolvedPath)
    const metaRes = Bun.spawnSync(
      ['git', '-C', dir, 'show', '-s', '--format=%H%x00%an%x00%at%x00%s', hash],
      { stdout: 'pipe', stderr: 'ignore', timeout: 300 },
    )
    if (metaRes.exitCode !== 0)
      return null
    const [fullHash, author, atRaw, summary] = new TextDecoder().decode(metaRes.stdout).trim().split('\0')
    if (!fullHash)
      return null

    const diffRes = Bun.spawnSync(
      ['git', '-C', dir, 'show', '--no-color', '--format=', '--unified=2', hash, '--', basename(resolvedPath)],
      { stdout: 'pipe', stderr: 'ignore', timeout: 350 },
    )
    if (diffRes.exitCode !== 0)
      return null
    const rawDiff = new TextDecoder().decode(diffRes.stdout).trim()
    const lines = tokenizeDiffLines(rawDiff, boundedLines)
    const result: LocalCommitDiff = {
      hash: fullHash,
      shortHash: fullHash.slice(0, 7),
      author: (author || 'Unknown').trim(),
      summary: (summary || 'Commit').trim(),
      relativeTime: formatUnixRelative(Number(atRaw) || 0),
      displayPath: toDisplayPath(resolvedPath),
      lines,
    }
    touchMapLru(commitDiffCache, cacheKey, result, COMMIT_DIFF_CACHE_MAX)
    return result
  }
  catch {
    return null
  }
}

export async function readGitCommitDiffAsync(input: {
  file: string
  hash: string
  localPath?: string
  allowedRoots?: string[]
  maxLines?: number
}): Promise<LocalCommitDiff | null> {
  const hash = String(input.hash || '').trim()
  if (!/^[0-9a-f]{7,40}$/i.test(hash))
    return null
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return null
  const boundedLines = Math.min(120, Math.max(20, Number(input.maxLines) || 80))
  const cacheKey = `${resolvedPath}|${hash}|${boundedLines}`
  const cached = commitDiffCache.get(cacheKey)
  if (cached) {
    touchMapLru(commitDiffCache, cacheKey, cached, COMMIT_DIFF_CACHE_MAX)
    return cached
  }
  try {
    const dir = dirname(resolvedPath)
    const [metaRaw, diffRaw] = await Promise.all([
      runGitCommandAsync(['-C', dir, 'show', '-s', '--format=%H%x00%an%x00%at%x00%s', hash], 300),
      runGitCommandAsync(['-C', dir, 'show', '--no-color', '--format=', '--unified=2', hash, '--', basename(resolvedPath)], 350),
    ])
    if (!metaRaw || diffRaw === null)
      return null
    const [fullHash, author, atRaw, summary] = metaRaw.trim().split('\0')
    if (!fullHash)
      return null
    const result: LocalCommitDiff = {
      hash: fullHash,
      shortHash: fullHash.slice(0, 7),
      author: (author || 'Unknown').trim(),
      summary: (summary || 'Commit').trim(),
      relativeTime: formatUnixRelative(Number(atRaw) || 0),
      displayPath: toDisplayPath(resolvedPath),
      lines: tokenizeDiffLines(diffRaw.trim(), boundedLines),
    }
    touchMapLru(commitDiffCache, cacheKey, result, COMMIT_DIFF_CACHE_MAX)
    return result
  }
  catch {
    return null
  }
}

function whichBinary(name: string): string | null {
  const found = typeof Bun !== 'undefined' && typeof Bun.which === 'function' ? Bun.which(name) : null
  if (found)
    return found
  const home = homedir()
  const candidates = [
    join(home, '.local/bin', name),
    join(home, '.local/share/pantry/global/bin', name),
    join(home, '.bun/bin', name),
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate))
      return candidate
  }
  return null
}

function hasMacApp(appName: string): boolean {
  return existsSync(`/Applications/${appName}.app`) || existsSync(join(homedir(), 'Applications', `${appName}.app`))
}

let cachedTzOffsetMinutes: number | null = null

function readSystemTzOffsetMinutes(): number {
  if (cachedTzOffsetMinutes !== null)
    return cachedTzOffsetMinutes
  const jsOffset = -new Date().getTimezoneOffset()
  if (jsOffset !== 0) {
    cachedTzOffsetMinutes = jsOffset
    return jsOffset
  }
  try {
    const res = Bun.spawnSync(['date', '+%z'], { stdout: 'pipe', stderr: 'ignore', timeout: 250 })
    if (res.exitCode === 0) {
      const text = new TextDecoder().decode(res.stdout).trim()
      const m = text.match(/^([+-])(\d{2})(\d{2})$/)
      if (m) {
        const sign = m[1] === '-' ? -1 : 1
        cachedTzOffsetMinutes = sign * (Number(m[2]) * 60 + Number(m[3]))
        return cachedTzOffsetMinutes
      }
    }
  }
  catch {}
  cachedTzOffsetMinutes = 0
  return 0
}

/** Detect installed editors, AI coding CLIs, and preferred macOS terminal (cached for 60s). */
export function detectLocalCapabilities(forceRefresh = false, geminiApiKey?: string): LocalDesktopCapabilities {
  const now = Date.now()
  if (!forceRefresh && !geminiApiKey && capabilitiesCache && now - capabilitiesCache.at < CAPABILITIES_TTL_MS)
    return capabilitiesCache.value

  const editors: PreferredEditor[] = []
  if (hasMacApp('Zed') || whichBinary('zed'))
    editors.push('zed')
  if (hasMacApp('Antigravity') || whichBinary('agy'))
    editors.push('antigravity')
  if (hasMacApp('Cursor') || whichBinary('cursor'))
    editors.push('cursor')
  if (hasMacApp('Visual Studio Code') || whichBinary('code'))
    editors.push('vscode')
  if (hasMacApp('Windsurf') || whichBinary('windsurf'))
    editors.push('windsurf')
  if (hasMacApp('Sublime Text') || whichBinary('subl'))
    editors.push('sublime')
  if (hasMacApp('WebStorm') || whichBinary('webstorm'))
    editors.push('webstorm')

  const antigravityApp = hasMacApp('Antigravity')
  const geminiCli = Boolean(whichBinary('gemini'))
  const providerModes = detectAiProviderModes(geminiApiKey)
  const aiClis: AiCliTool[] = []
  if (whichBinary('claude'))
    aiClis.push('claude')
  if (whichBinary('codex'))
    aiClis.push('codex')
  if (whichBinary('agy') || geminiCli)
    aiClis.push('agy')

  let terminal: LocalDesktopCapabilities['terminal'] = 'terminal'
  if (hasMacApp('Ghostty'))
    terminal = 'ghostty'
  else if (hasMacApp('Warp'))
    terminal = 'warp'
  else if (hasMacApp('iTerm'))
    terminal = 'iterm'

  const value: LocalDesktopCapabilities = {
    editors,
    aiClis,
    antigravityApp,
    geminiCli,
    geminiApiConfigured: providerModes.agy === 'api',
    providerModes,
    terminal,
    homeDir: homedir(),
    tzOffsetMinutes: readSystemTzOffsetMinutes(),
  }
  capabilitiesCache = { value, at: now }
  return value
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function copyTextWithPbcopy(text: string): boolean {
  try {
    const res = Bun.spawnSync(['pbcopy'], {
      stdin: new TextEncoder().encode(text),
      stdout: 'ignore',
      stderr: 'ignore',
      timeout: 1500,
    })
    return res.exitCode === 0
  }
  catch {
    return false
  }
}

/**
 * Launch Claude Code, Codex CLI, or Antigravity (with Gemini 4 Neon model) directly
 * in the user's macOS terminal inside the resolved project root with the enriched
 * BugHQ fix prompt preloaded. When `tool === 'agy'` and the `agy` CLI is not installed
 * but `Antigravity.app` is available, copies the prompt and opens Antigravity in the
 * project workspace.
 */
export function launchAiCliInTerminal(input: {
  tool: AiCliTool
  prompt: string
  model?: AntigravityNeonModel | string
  localPath?: string
  allowedRoots?: string[]
}): {
  ok: boolean
  tool: AiCliTool
  cwd: string
  mode?: 'terminal' | 'app'
  terminal?: string
  app?: string
  model?: string
  error?: string
} {
  const tool: AiCliTool = input.tool === 'codex' ? 'codex' : (input.tool === 'agy' ? 'agy' : 'claude')
  const prompt = String(input.prompt || '').trim()
  if (!prompt)
    return { ok: false, tool, cwd: '', error: 'Prompt text is required.' }

  const neonModel: AntigravityNeonModel = isAntigravityNeonModel(input.model)
    ? input.model
    : DEFAULT_ANTIGRAVITY_MODEL

  const roots = normalizeRoots([
    ...(input.localPath ? [input.localPath] : []),
    ...(input.allowedRoots ?? []),
  ])
  let cwd = homedir()
  if (input.localPath) {
    const expanded = expandHome(input.localPath)
    if (expanded && existsSync(expanded)) {
      try {
        const real = realpathSync(expanded)
        if (statSync(real).isDirectory() && (roots.length === 0 || isWithinAllowedRoots(real, roots)))
          cwd = real
      }
      catch {}
    }
  }

  const cliBin = whichBinary(tool) || (tool === 'agy' ? whichBinary('gemini') : null)
  if (!cliBin) {
    if (tool === 'agy' && hasMacApp('Antigravity')) {
      const neonPrompt = `[Antigravity Model: ${neonModel}]\n\n${prompt}`
      copyTextWithPbcopy(neonPrompt)
      try {
        const args = cwd && cwd !== homedir() ? ['open', '-a', 'Antigravity', cwd] : ['open', '-a', 'Antigravity']
        const proc = Bun.spawn(args, { stdout: 'ignore', stderr: 'ignore' })
        proc.unref?.()
        return { ok: true, tool, cwd, mode: 'app', app: 'Antigravity', model: neonModel }
      }
      catch (err) {
        return { ok: false, tool, cwd, error: err instanceof Error ? err.message : 'Could not open Antigravity.' }
      }
    }
    return { ok: false, tool, cwd, error: `${tool} CLI was not found on PATH.` }
  }

  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const promptFile = join(tmpdir(), `bughq-prompt-${stamp}.md`)
  const scriptFile = join(tmpdir(), `bughq-ai-${tool}-${stamp}.command`)
  writeFileSync(promptFile, `${prompt}\n`, { mode: 0o600 })

  const requestedModel = String(input.model || '').trim()
  let execLine = `exec ${shellSingleQuote(cliBin)} "$PROMPT_CONTENT"`
  if (tool === 'agy') {
    const isGeminiBin = basename(cliBin) === 'gemini'
    execLine = isGeminiBin
      ? `exec ${shellSingleQuote(cliBin)} -i "$PROMPT_CONTENT"`
      : `exec ${shellSingleQuote(cliBin)} --model ${shellSingleQuote(neonModel)} "$PROMPT_CONTENT"`
  }
  else if (tool === 'claude' && requestedModel) {
    const alias = requestedModel.includes('haiku') ? 'haiku' : (requestedModel.includes('sonnet') ? 'sonnet' : 'opus')
    execLine = `exec ${shellSingleQuote(cliBin)} --model ${shellSingleQuote(alias)} "$PROMPT_CONTENT"`
  }
  else if (tool === 'codex' && requestedModel) {
    execLine = `exec ${shellSingleQuote(cliBin)} -m ${shellSingleQuote(requestedModel)} "$PROMPT_CONTENT"`
  }

  const scriptBody = [
    '#!/bin/zsh',
    `cd ${shellSingleQuote(cwd)} || exit 1`,
    `PROMPT_CONTENT=$(cat ${shellSingleQuote(promptFile)})`,
    `rm -f ${shellSingleQuote(promptFile)} ${shellSingleQuote(scriptFile)}`,
    execLine,
    '',
  ].join('\n')
  writeFileSync(scriptFile, scriptBody, { mode: 0o700 })
  try {
    chmodSync(scriptFile, 0o700)
  }
  catch {}

  const caps = detectLocalCapabilities()
  const appMap: Record<LocalDesktopCapabilities['terminal'], string | null> = {
    ghostty: 'Ghostty',
    warp: 'Warp',
    iterm: 'iTerm',
    terminal: 'Terminal',
  }
  const appName = appMap[caps.terminal]
  try {
    const args = appName ? ['open', '-a', appName, scriptFile] : ['open', scriptFile]
    const proc = Bun.spawn(args, { stdout: 'ignore', stderr: 'ignore' })
    proc.unref?.()
    return {
      ok: true,
      tool,
      cwd,
      mode: 'terminal',
      terminal: appName || 'Terminal',
      ...(tool === 'agy' ? { model: neonModel } : {}),
    }
  }
  catch (err) {
    return { ok: false, tool, cwd, error: err instanceof Error ? err.message : 'Could not launch terminal.' }
  }
}

export function buildAbsoluteEditorUri(
  editor: PreferredEditor,
  absPath: string,
  line?: number | string | null,
  col?: number | string | null,
): string {
  const clean = absPath.startsWith('/') ? absPath : `/${absPath}`
  const lineNum = line != null && String(line).trim() ? Number(line) : null
  const colNum = col != null && String(col).trim() ? Number(col) : null
  const suffix = lineNum && Number.isFinite(lineNum)
    ? `:${Math.max(1, Math.floor(lineNum))}${colNum && Number.isFinite(colNum) ? `:${Math.max(1, Math.floor(colNum))}` : ''}`
    : ''
  const encodedPath = clean.split('/').map(seg => encodeURIComponent(seg)).join('/')
  if (editor === 'cursor')
    return `cursor://file${encodedPath}${suffix}`
  if (editor === 'zed')
    return `zed://file${encodedPath}${suffix}`
  if (editor === 'antigravity')
    return `antigravity://file${encodedPath}${suffix}`
  if (editor === 'windsurf')
    return `windsurf://file${encodedPath}${suffix}`
  if (editor === 'sublime')
    return `subl://open?url=file://${encodedPath}${lineNum && Number.isFinite(lineNum) ? `&line=${Math.max(1, Math.floor(lineNum))}` : ''}${colNum && Number.isFinite(colNum) ? `&column=${Math.max(1, Math.floor(colNum))}` : ''}`
  if (editor === 'webstorm')
    return `webstorm://open?file=${encodeURIComponent(clean)}${lineNum && Number.isFinite(lineNum) ? `&line=${Math.max(1, Math.floor(lineNum))}` : ''}`
  return `vscode://file${encodedPath}${suffix}`
}

function splitCommandArgs(template: string): string[] {
  const args: string[] = []
  let current = ''
  let quote: '"' | '\'' | null = null
  for (let i = 0; i < template.length; i++) {
    const ch = template[i]!
    if (quote) {
      if (ch === quote)
        quote = null
      else
        current += ch
      continue
    }
    if (ch === '"' || ch === '\'') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        args.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current)
    args.push(current)
  return args
}

export function openLocalSourceInEditor(input: {
  editor?: PreferredEditor
  customCommand?: string
  file: string
  line?: number | string | null
  col?: number | string | null
  localPath?: string
  allowedRoots?: string[]
}): { ok: boolean, url?: string, resolvedPath?: string, fileName?: string, error?: string } {
  const editor: PreferredEditor = isPreferredEditor(input.editor) ? input.editor : 'zed'
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return { ok: false, error: 'Could not locate this file inside your discovered local projects.' }

  const lineNum = input.line != null && String(input.line).trim() ? Number(input.line) : null
  const colNum = input.col != null && String(input.col).trim() ? Number(input.col) : null
  const safeLine = lineNum && Number.isFinite(lineNum) ? Math.max(1, Math.floor(lineNum)) : 1
  const safeCol = colNum && Number.isFinite(colNum) ? Math.max(1, Math.floor(colNum)) : 1
  const pathWithPos = `${resolvedPath}:${safeLine}${colNum && Number.isFinite(colNum) ? `:${safeCol}` : ''}`

  if (editor === 'custom') {
    const template = String(input.customCommand || '').trim()
    if (!template)
      return { ok: false, resolvedPath, fileName: basename(resolvedPath), error: 'Configure a custom IDE command in Settings first (e.g. zed {path}:{line}:{col}).' }
    const rawParts = splitCommandArgs(template)
    if (rawParts.length === 0)
      return { ok: false, resolvedPath, fileName: basename(resolvedPath), error: 'Custom IDE command is empty.' }
    const cmdBin = whichBinary(rawParts[0]!) || rawParts[0]!
    const hasPlaceholder = rawParts.some(p => /\{(?:path|line|col)\}/.test(p))
    const expandedArgs = rawParts.slice(1).map(part =>
      part
        .replace(/\{path\}/g, resolvedPath)
        .replace(/\{line\}/g, String(safeLine))
        .replace(/\{col\}/g, String(safeCol)),
    )
    if (!hasPlaceholder)
      expandedArgs.push(pathWithPos)
    try {
      const proc = Bun.spawn([cmdBin, ...expandedArgs], { stdout: 'ignore', stderr: 'ignore' })
      proc.unref?.()
      return { ok: true, resolvedPath, fileName: basename(resolvedPath) }
    }
    catch (err) {
      return { ok: false, resolvedPath, fileName: basename(resolvedPath), error: err instanceof Error ? err.message : 'Could not run custom IDE command.' }
    }
  }

  // Prefer native CLI binaries where available (e.g. `zed path:line:col` focuses Zed cleanly).
  if (editor === 'zed') {
    const zedBin = whichBinary('zed')
    if (zedBin) {
      try {
        const proc = Bun.spawn([zedBin, pathWithPos], { stdout: 'ignore', stderr: 'ignore' })
        proc.unref?.()
        return { ok: true, url: buildAbsoluteEditorUri('zed', resolvedPath, safeLine, colNum), resolvedPath, fileName: basename(resolvedPath) }
      }
      catch {}
    }
  }
  else if (editor === 'sublime') {
    const sublBin = whichBinary('subl')
    if (sublBin) {
      try {
        const proc = Bun.spawn([sublBin, pathWithPos], { stdout: 'ignore', stderr: 'ignore' })
        proc.unref?.()
        return { ok: true, url: buildAbsoluteEditorUri('sublime', resolvedPath, safeLine, colNum), resolvedPath, fileName: basename(resolvedPath) }
      }
      catch {}
    }
  }
  else if (editor === 'webstorm') {
    const wsBin = whichBinary('webstorm')
    if (wsBin) {
      try {
        const proc = Bun.spawn([wsBin, '--line', String(safeLine), resolvedPath], { stdout: 'ignore', stderr: 'ignore' })
        proc.unref?.()
        return { ok: true, url: buildAbsoluteEditorUri('webstorm', resolvedPath, safeLine, colNum), resolvedPath, fileName: basename(resolvedPath) }
      }
      catch {}
    }
  }

  const url = buildAbsoluteEditorUri(editor, resolvedPath, input.line, input.col)
  try {
    const proc = Bun.spawn(['open', url], { stdout: 'ignore', stderr: 'ignore' })
    proc.unref?.()
    return { ok: true, url, resolvedPath, fileName: basename(resolvedPath) }
  }
  catch (err) {
    return { ok: false, url, resolvedPath, error: err instanceof Error ? err.message : 'Could not launch editor.' }
  }
}
