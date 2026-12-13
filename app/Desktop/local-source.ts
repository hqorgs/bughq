import { chmodSync, existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { detectCodeLanguage, tokenizeCodeSnippet, tokenizeDiffLines } from '../../resources/functions/bughq-highlight'
import type { HighlightedCodeLine, HighlightedDiffLine, HighlightLanguage } from '../../resources/functions/bughq-highlight'
import type { AiCliTool, PreferredEditor } from '../../resources/functions/bughq-issues'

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
  terminal: 'ghostty' | 'warp' | 'iterm' | 'terminal'
}

const MAX_SNIPPET_FILE_BYTES = 512 * 1024
const SENSITIVE_FILE_RE = /(?:^|\/)(?:\.env(?:\..*)?|id_rsa|id_ed25519|\.npmrc|\.netrc|credentials\.json)$/i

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
    const text = new TextDecoder().decode(res.stdout).trim()
    if (!text)
      return null
    const lines = text.split('\n')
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
    return {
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
      ['git', '-C', dir, 'status', '--porcelain', '--', basename(resolvedPath)],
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
    const text = new TextDecoder().decode(res.stdout).trim()
    if (!text)
      return []
    const out: LocalSourceBlame[] = []
    for (const line of text.split('\n')) {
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
    const lines = tokenizeDiffLines(rawDiff, Math.min(120, Math.max(20, Number(input.maxLines) || 80)))
    return {
      hash: fullHash,
      shortHash: fullHash.slice(0, 7),
      author: (author || 'Unknown').trim(),
      summary: (summary || 'Commit').trim(),
      relativeTime: formatUnixRelative(Number(atRaw) || 0),
      displayPath: toDisplayPath(resolvedPath),
      lines,
    }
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

/** Detect installed editors, AI coding CLIs, and preferred macOS terminal. */
export function detectLocalCapabilities(): LocalDesktopCapabilities {
  const editors: PreferredEditor[] = []
  if (hasMacApp('Cursor') || whichBinary('cursor'))
    editors.push('cursor')
  if (hasMacApp('Visual Studio Code') || whichBinary('code'))
    editors.push('vscode')
  if (hasMacApp('Zed') || whichBinary('zed'))
    editors.push('zed')
  if (hasMacApp('Antigravity') || whichBinary('agy'))
    editors.push('antigravity')

  const aiClis: AiCliTool[] = []
  if (whichBinary('claude'))
    aiClis.push('claude')
  if (whichBinary('codex'))
    aiClis.push('codex')
  if (whichBinary('agy'))
    aiClis.push('agy')

  let terminal: LocalDesktopCapabilities['terminal'] = 'terminal'
  if (hasMacApp('Ghostty'))
    terminal = 'ghostty'
  else if (hasMacApp('Warp'))
    terminal = 'warp'
  else if (hasMacApp('iTerm'))
    terminal = 'iterm'

  return { editors, aiClis, terminal }
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * Launch Claude Code or Codex CLI directly in the user's macOS terminal inside
 * the resolved project root with the enriched BugHQ fix prompt preloaded.
 */
export function launchAiCliInTerminal(input: {
  tool: AiCliTool
  prompt: string
  localPath?: string
  allowedRoots?: string[]
}): { ok: boolean, tool: AiCliTool, cwd: string, terminal?: string, error?: string } {
  const tool: AiCliTool = input.tool === 'codex' ? 'codex' : (input.tool === 'agy' ? 'agy' : 'claude')
  const prompt = String(input.prompt || '').trim()
  if (!prompt)
    return { ok: false, tool, cwd: '', error: 'Prompt text is required.' }

  const cliBin = whichBinary(tool)
  if (!cliBin)
    return { ok: false, tool, cwd: '', error: `${tool} CLI was not found on PATH.` }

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

  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const promptFile = join(tmpdir(), `bughq-prompt-${stamp}.md`)
  const scriptFile = join(tmpdir(), `bughq-ai-${tool}-${stamp}.command`)
  writeFileSync(promptFile, `${prompt}\n`, { mode: 0o600 })

  const scriptBody = [
    '#!/bin/zsh',
    `cd ${shellSingleQuote(cwd)} || exit 1`,
    `PROMPT_CONTENT=$(cat ${shellSingleQuote(promptFile)})`,
    `rm -f ${shellSingleQuote(promptFile)} ${shellSingleQuote(scriptFile)}`,
    `exec ${shellSingleQuote(cliBin)} "$PROMPT_CONTENT"`,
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
    return { ok: true, tool, cwd, terminal: appName || 'Terminal' }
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
  return `vscode://file${encodedPath}${suffix}`
}

export function openLocalSourceInEditor(input: {
  editor?: PreferredEditor
  file: string
  line?: number | string | null
  col?: number | string | null
  localPath?: string
  allowedRoots?: string[]
}): { ok: boolean, url?: string, resolvedPath?: string, fileName?: string, error?: string } {
  const editor: PreferredEditor = (input.editor === 'vscode' || input.editor === 'zed' || input.editor === 'antigravity' || input.editor === 'cursor')
    ? input.editor
    : 'cursor'
  const resolvedPath = resolveLocalSourceFile(input.file, input.localPath, input.allowedRoots)
  if (!resolvedPath)
    return { ok: false, error: 'Could not locate this file inside your discovered local projects.' }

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
