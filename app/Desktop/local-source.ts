import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { detectCodeLanguage, tokenizeCodeSnippet } from '../../resources/functions/bughq-highlight'
import type { HighlightedCodeLine, HighlightLanguage } from '../../resources/functions/bughq-highlight'
import type { PreferredEditor } from '../../resources/functions/bughq-issues'

export interface LocalSourceSnippet {
  resolvedPath: string
  displayPath: string
  language: HighlightLanguage
  line: number
  startLine: number
  lines: HighlightedCodeLine[]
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
    return {
      resolvedPath,
      displayPath: toDisplayPath(resolvedPath),
      language,
      line: clampedLine,
      startLine: startIdx + 1,
      lines: tokenizeCodeSnippet(slice, language, startIdx + 1, clampedLine),
    }
  }
  catch {
    return null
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
