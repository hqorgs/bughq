import type { AgentHandler } from '@stacksjs/desktop-build'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { decryptValue, isEncryptedValue } from '@stacksjs/env'
import { createAiCouncilManager } from './ai-council'
import type { AiCouncilProvider } from './ai-council'
import { detectLocalCapabilities, launchAiCliInTerminal, openLocalSourceInEditor, readGitCommitDiffAsync, readLocalSourceSnippetAsync } from './local-source'
import type { AiCliTool, PreferredEditor } from '../../resources/functions/bughq-issues'

export type HQServiceId = 'bughq' | 'loghq' | 'analyticshq' | 'commshq' | 'statushq' | 'hqsupport'

export interface ServiceDiscoverySpec {
  service: HQServiceId
  defaultUrl: string
  defaultName: string
  urlKeys: string[]
  readKeyKeys: string[]
  triageTokenKeys?: string[]
  projectKeys?: string[]
  requireProject?: boolean
}

export interface DiscoveredProfile {
  id: string
  name: string
  url: string
  readKey: string
  triageToken?: string
  project?: string
  source: 'saved' | 'stacks' | 'env'
  localPath?: string
  envFile?: string
  updatedAt: string
}

export interface DesktopSettingsState {
  autoScan: boolean
  scanRoots: string[]
  refreshIntervalSec: number
  geminiApiKey?: string
  geminiApiKeySet?: boolean
}

export interface DiscoverySnapshot {
  profiles: DiscoveredProfile[]
  activeProfileId: string
  scanRoots: string[]
  autoScan: boolean
  refreshIntervalSec: number
  stacksRegistryPath: string
  stacksRegistryExists: boolean
  scannedAt: string
}

interface SavedProfilesFile {
  activeId: string | null
  profiles: Array<{
    id: string
    name: string
    url: string
    readKey: string
    triageToken?: string
    localPath?: string
    project?: string
    updatedAt: string
  }>
  overrides?: Record<string, { localPath?: string, triageToken?: string }>
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'storage',
  'dist',
  '.build',
  '.next',
  '.nuxt',
  '.output',
  'vendor',
  'Pods',
  'DerivedData',
  'hq-worktrees',
  'worktrees',
  'pantry',
  'zig-out',
  'zig-cache',
  '.zig-cache',
  '.cache',
  'coverage',
  'tmp',
  'temp',
  '.venv',
  'venv',
  'target',
  'build',
  'out',
  'docs',
  'public',
  'resources',
  'database',
  'config',
  'scripts',
  'tests',
  'test',
  'fixtures',
  'examples',
  'third_party',
  'Carthage',
  'Library',
  'logs',
])

const GENERIC_APP_NAMES = new Set([
  'stacks',
  'app',
  'my app',
  'my-app',
  'laravel',
  'default',
  'application',
])

const DEFAULT_SCAN_ROOT_SEGMENTS = [
  ['Code'],
  ['Code', 'Apps'],
  ['Projects'],
  ['Developer'],
  ['Sites'],
  ['Workspace'],
  ['src'],
]

export function defaultScanRoots(): string[] {
  const home = homedir()
  const roots: string[] = []
  const seen = new Set<string>()
  for (const segs of DEFAULT_SCAN_ROOT_SEGMENTS) {
    const full = join(home, ...segs)
    if (!existsSync(full))
      continue
    try {
      const real = realpathSync(full)
      if (!statSync(real).isDirectory() || seen.has(real))
        continue
      seen.add(real)
      roots.push(toTildePath(full))
    }
    catch { /* skip inaccessible */ }
  }
  if (roots.length === 0)
    roots.push('~/Code', '~/Code/Apps')
  return roots
}

export function toTildePath(absPath: string): string {
  const home = homedir()
  if (absPath === home)
    return '~'
  if (absPath.startsWith(`${home}/`))
    return `~${absPath.slice(home.length)}`
  return absPath
}

export function expandTildePath(input: string): string {
  const trimmed = input.trim()
  if (!trimmed)
    return ''
  if (trimmed === '~')
    return homedir()
  if (trimmed.startsWith('~/'))
    return join(homedir(), trimmed.slice(2))
  return resolve(trimmed)
}

export function normalizeHostUrl(raw: unknown, fallback: string): string {
  const value = String(raw ?? '').trim().replace(/\/+$/, '')
  if (!value)
    return fallback
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`
  const parsed = new URL(withScheme)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    throw new Error('URL must use http or https.')
  return parsed.origin
}

export function makeProfileId(service: string, url: string, project?: string, name?: string): string {
  const host = url.replace(/^https?:\/\//i, '').replace(/[^\w.-]+/g, '-')
  const slug = (project || name || 'default').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'default'
  return `${service}:${host}:${slug}`
}

function prettifyProjectName(dirName: string, appName?: string): string {
  const cleanedApp = (appName ?? '').trim()
  const dirLower = dirName.toLowerCase()
  if (cleanedApp && (!GENERIC_APP_NAMES.has(cleanedApp.toLowerCase()) || dirLower === cleanedApp.toLowerCase()))
    return cleanedApp
  const known: Record<string, string> = {
    'stacks': 'Stacks',
    'bughq': 'BugHQ',
    'loghq': 'LogHQ',
    'commshq': 'CommsHQ',
    'statushq': 'StatusHQ',
    'analyticshq': 'AnalyticsHQ',
    'mapshq': 'MapsHQ',
    'hq.support': 'HQ.support',
    'soulencelaw': 'Soulence Law',
    'votescape': 'Votescape',
    'smakelo': 'Smakelo',
    'vpn': 'VPN',
    'remote-desk': 'Remote Desk',
  }
  if (known[dirLower])
    return known[dirLower]
  return dirName
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim() || dirName
}

function parseEnvContent(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#'))
      continue
    const match = /^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line)
    if (!match)
      continue
    const key = match[1]
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith('\'') && value.endsWith('\''))) {
      value = value.slice(1, -1)
    }
    else {
      const hashIdx = value.indexOf(' #')
      if (hashIdx >= 0)
        value = value.slice(0, hashIdx).trim()
    }
    out[key] = value
  }
  return out
}

function readEnvRawSafe(filePath: string): string {
  if (!existsSync(filePath))
    return ''
  try {
    return readFileSync(filePath, 'utf8')
  }
  catch {
    return ''
  }
}

function readEnvFileSafe(filePath: string): Record<string, string> {
  const raw = readEnvRawSafe(filePath)
  return raw ? parseEnvContent(raw) : {}
}

function resolveMaybeEncrypted(value: string | undefined, privateKeys: string[]): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed)
    return ''
  if (!isEncryptedValue(trimmed))
    return trimmed
  for (const key of privateKeys) {
    if (!key)
      continue
    try {
      const plain = decryptValue(trimmed, key)
      if (plain)
        return plain.trim()
    }
    catch { /* try next private key */ }
  }
  return ''
}

function collectProjectDirs(scanRoots: string[]): string[] {
  const dirs: string[] = []
  const visitedReal = new Set<string>()

  function walk(dir: string, depth: number, needsRealpath: boolean): void {
    if (depth > 3)
      return
    let key = dir
    if (needsRealpath) {
      if (!existsSync(dir))
        return
      try {
        key = realpathSync(dir)
        if (depth === 0 && !statSync(key).isDirectory())
          return
      }
      catch {
        return
      }
    }
    if (visitedReal.has(key))
      return
    visitedReal.add(key)

    let hasEnv = false
    let hasGit = false
    const childDirs: Array<{ path: string, isLink: boolean }> = []
    try {
      const dirents = readdirSync(dir, { withFileTypes: true })
      for (const entry of dirents) {
        const name = typeof entry === 'string' ? entry : entry.name
        if (name === '.git') {
          hasGit = true
          continue
        }
        if (name === '.env' || name === '.env.local' || name === '.env.production') {
          hasEnv = true
          continue
        }
        if (depth >= 3 || name.startsWith('.') || SKIP_DIRS.has(name) || name.endsWith('-worktrees'))
          continue
        if (typeof entry === 'string') {
          const child = join(dir, name)
          try {
            if (statSync(child).isDirectory())
              childDirs.push({ path: child, isLink: true })
          }
          catch { /* skip broken symlinks */ }
        }
        else if (entry.isDirectory()) {
          childDirs.push({ path: join(dir, name), isLink: false })
        }
        else if (entry.isSymbolicLink()) {
          const child = join(dir, name)
          try {
            if (statSync(child).isDirectory())
              childDirs.push({ path: child, isLink: true })
          }
          catch { /* skip broken symlinks */ }
        }
      }
    }
    catch {
      return
    }

    if (hasEnv)
      dirs.push(dir)

    // A git repository (outside the root itself) is already a project root; never crawl
    // deep into its internal source/build/package directories.
    if (depth >= 3 || (depth > 0 && hasGit))
      return

    for (const child of childDirs)
      walk(child.path, depth + 1, child.isLink)
  }

  for (const rawRoot of scanRoots) {
    const abs = expandTildePath(rawRoot)
    if (abs)
      walk(abs, 0, true)
  }

  return dirs
}

function extractFromProjectDir(dir: string, spec: ServiceDiscoverySpec): DiscoveredProfile | null {
  // Fast pre-filter: skip full .env parsing and decryption unless at least one env layer
  // actually mentions one of this service's read keys.
  const rawLocal = readEnvRawSafe(join(dir, '.env.local'))
  const rawBase = readEnvRawSafe(join(dir, '.env'))
  const rawProd = readEnvRawSafe(join(dir, '.env.production'))
  const hasCandidateKey = spec.readKeyKeys.some(k => rawLocal.includes(k) || rawBase.includes(k) || rawProd.includes(k))
  if (!hasCandidateKey)
    return null

  const envLocal = rawLocal ? parseEnvContent(rawLocal) : {}
  const envBase = rawBase ? parseEnvContent(rawBase) : {}
  const envProd = rawProd ? parseEnvContent(rawProd) : {}
  const envKeys = readEnvFileSafe(join(dir, '.env.keys'))

  const privateKeys = [
    envKeys.DOTENV_PRIVATE_KEY_PRODUCTION,
    envKeys.DOTENV_PRIVATE_KEY,
    envKeys.DOTENV_PRIVATE_KEY_LOCAL,
  ].filter((k): k is string => Boolean(k && k.trim()))

  const layers: Array<{ label: string, values: Record<string, string> }> = [
    { label: '.env.local', values: envLocal },
    { label: '.env', values: envBase },
    { label: '.env.production', values: envProd },
  ]

  let readKey = ''
  let matchedEnvFile = '.env'
  for (const layer of layers) {
    for (const keyName of spec.readKeyKeys) {
      const candidate = resolveMaybeEncrypted(layer.values[keyName], privateKeys)
      if (candidate) {
        readKey = candidate
        matchedEnvFile = layer.label
        break
      }
    }
    if (readKey)
      break
  }
  if (!readKey)
    return null

  let project: string | undefined
  if (spec.projectKeys && spec.projectKeys.length > 0) {
    for (const layer of layers) {
      for (const keyName of spec.projectKeys) {
        const candidate = resolveMaybeEncrypted(layer.values[keyName], privateKeys)
        if (candidate) {
          project = candidate
          break
        }
      }
      if (project)
        break
    }
    if (spec.requireProject && !project)
      return null
  }

  let rawUrl = ''
  for (const layer of layers) {
    for (const keyName of spec.urlKeys) {
      const candidate = resolveMaybeEncrypted(layer.values[keyName], privateKeys)
      if (candidate) {
        rawUrl = candidate
        break
      }
    }
    if (rawUrl)
      break
  }

  let url: string
  try {
    url = normalizeHostUrl(rawUrl, spec.defaultUrl)
  }
  catch {
    url = spec.defaultUrl
  }

  let rawAppName = ''
  for (const layer of layers) {
    const candidate = resolveMaybeEncrypted(layer.values.APP_NAME, privateKeys)
    if (candidate) {
      rawAppName = candidate
      break
    }
  }

  const name = prettifyProjectName(basename(dir), rawAppName)
  const id = makeProfileId(spec.service, url, project, name)
  let updatedAt = new Date().toISOString()
  try {
    updatedAt = statSync(join(dir, matchedEnvFile)).mtime.toISOString()
  }
  catch { /* ignore */ }

  let triageToken = ''
  if (spec.triageTokenKeys && spec.triageTokenKeys.length > 0) {
    for (const layer of layers) {
      for (const keyName of spec.triageTokenKeys) {
        const candidate = resolveMaybeEncrypted(layer.values[keyName], privateKeys)
        if (candidate) {
          triageToken = candidate
          break
        }
      }
      if (triageToken)
        break
    }
  }

  return {
    id,
    name,
    url,
    readKey,
    ...(triageToken ? { triageToken } : {}),
    ...(project ? { project } : {}),
    source: 'env',
    localPath: toTildePath(dir),
    envFile: matchedEnvFile,
    updatedAt,
  }
}

export function scanLocalProjectProfiles(spec: ServiceDiscoverySpec, scanRoots: string[]): DiscoveredProfile[] {
  const dirs = collectProjectDirs(scanRoots)
  const found: DiscoveredProfile[] = []
  for (const dir of dirs) {
    const profile = extractFromProjectDir(dir, spec)
    if (profile)
      found.push(profile)
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

export function readStacksRegistryProfiles(spec: ServiceDiscoverySpec, stacksRegistryPath: string): DiscoveredProfile[] {
  if (!existsSync(stacksRegistryPath))
    return []
  try {
    const parsed = JSON.parse(readFileSync(stacksRegistryPath, 'utf8')) as { profiles?: Array<Record<string, unknown>> }
    if (!Array.isArray(parsed.profiles))
      return []
    const out: DiscoveredProfile[] = []
    for (const row of parsed.profiles) {
      const rowService = String(row.service ?? '').toLowerCase()
      const matchesService = rowService === spec.service
        || (spec.service === 'hqsupport' && (rowService === 'hq.support' || rowService === 'support'))
      if (!matchesService || !row.readKey)
        continue
      try {
        const url = normalizeHostUrl(row.url, spec.defaultUrl)
        const project = row.project ? String(row.project).trim() : undefined
        if (spec.requireProject && !project)
          continue
        const name = String(row.name || project || spec.defaultName).trim()
        out.push({
          id: String(row.id || makeProfileId(spec.service, url, project, name)),
          name,
          url,
          readKey: String(row.readKey).trim(),
          ...(project ? { project } : {}),
          source: 'stacks',
          updatedAt: String(row.updatedAt || new Date().toISOString()),
        })
      }
      catch { /* skip invalid row */ }
    }
    return out
  }
  catch {
    return []
  }
}

function defaultDataDir(service: string): string {
  const fromEnv = process.env.STACKS_DESKTOP_DATA_DIR?.trim()
  if (fromEnv)
    return fromEnv
  const xdg = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config')
  return join(xdg, 'stacks', 'desktop', service)
}

function defaultStacksRegistryPath(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config')
  return join(xdg, 'stacks', 'hq-desktop.json')
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  })
}

export function createNativeDesktopAgentHandler(spec: ServiceDiscoverySpec, options?: {
  dataDir?: string
  stacksRegistryPath?: string
}): AgentHandler {
  const resolveDataDir = (): string => options?.dataDir ?? defaultDataDir(spec.service)
  const stacksRegistryPath = options?.stacksRegistryPath ?? defaultStacksRegistryPath()
  const profilesPath = (): string => join(resolveDataDir(), 'profiles.json')
  const settingsPath = (): string => join(resolveDataDir(), 'desktop-settings.json')
  const scanCachePath = (): string => join(resolveDataDir(), 'scan-cache.json')

  let cachedEnvProfiles: DiscoveredProfile[] | null = null
  let cachedAt = 0
  let cachedAllowedRoots: string[] | null = null
  let cachedAllowedRootsAt = 0
  const council = createAiCouncilManager()
  const CACHE_TTL_MS = 5 * 60_000
  const DISK_CACHE_TTL_MS = 24 * 60 * 60_000
  const ALLOWED_ROOTS_TTL_MS = 30_000

  function invalidateAllowedRoots(): void {
    cachedAllowedRoots = null
    cachedAllowedRootsAt = 0
  }

  function rootsKey(scanRoots: string[]): string {
    return [...scanRoots].sort().join('\n')
  }

  function readDiskScanCache(scanRoots: string[]): DiscoveredProfile[] | null {
    const path = scanCachePath()
    if (!existsSync(path))
      return null
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
        rootsKey?: string
        cachedAt?: number
        profiles?: DiscoveredProfile[]
      }
      if (!parsed || parsed.rootsKey !== rootsKey(scanRoots) || !Array.isArray(parsed.profiles))
        return null
      const age = Date.now() - (Number(parsed.cachedAt) || 0)
      if (age < 0 || age > DISK_CACHE_TTL_MS)
        return null
      return parsed.profiles
    }
    catch {
      return null
    }
  }

  function writeDiskScanCache(scanRoots: string[], profiles: DiscoveredProfile[]): void {
    try {
      writeSecureJson(scanCachePath(), {
        rootsKey: rootsKey(scanRoots),
        cachedAt: Date.now(),
        profiles,
      })
    }
    catch { /* non-fatal */ }
  }

  function readAllowedRootsFast(): string[] {
    const now = Date.now()
    if (cachedAllowedRoots && now - cachedAllowedRootsAt < ALLOWED_ROOTS_TTL_MS)
      return cachedAllowedRoots
    const settings = readSettings()
    const saved = readSavedStore()
    const envCached = cachedEnvProfiles ?? readDiskScanCache(settings.scanRoots) ?? []
    const stacks = readStacksRegistryProfiles(spec, stacksRegistryPath)
    const overridePaths = Object.values(saved.overrides ?? {})
      .map(o => o?.localPath)
      .filter((p): p is string => Boolean(p))
    cachedAllowedRoots = [
      ...settings.scanRoots,
      ...saved.profiles.map(p => p.localPath).filter((p): p is string => Boolean(p)),
      ...overridePaths,
      ...envCached.map(p => p.localPath).filter((p): p is string => Boolean(p)),
      ...stacks.map(p => p.localPath).filter((p): p is string => Boolean(p)),
    ]
    cachedAllowedRootsAt = now
    return cachedAllowedRoots
  }

  function writeSecureJson(filePath: string, payload: unknown): void {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    try {
      chmodSync(filePath, 0o600)
    }
    catch { /* ignore */ }
    invalidateAllowedRoots()
  }

  function readSettings(): DesktopSettingsState {
    const defaults: DesktopSettingsState = {
      autoScan: true,
      scanRoots: defaultScanRoots(),
      refreshIntervalSec: 60,
    }
    if (!existsSync(settingsPath()))
      return defaults
    try {
      const parsed = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<DesktopSettingsState>
      const scanRoots = Array.isArray(parsed.scanRoots) && parsed.scanRoots.length > 0
        ? parsed.scanRoots.map(r => String(r).trim()).filter(Boolean)
        : defaults.scanRoots
      return {
        autoScan: parsed.autoScan !== false,
        scanRoots,
        refreshIntervalSec: typeof parsed.refreshIntervalSec === 'number' && parsed.refreshIntervalSec >= 0
          ? parsed.refreshIntervalSec
          : defaults.refreshIntervalSec,
        ...(typeof parsed.geminiApiKey === 'string' && parsed.geminiApiKey.trim()
          ? { geminiApiKey: parsed.geminiApiKey.trim(), geminiApiKeySet: true }
          : { geminiApiKeySet: false }),
      }
    }
    catch {
      return defaults
    }
  }

  function writeSettings(next: Partial<DesktopSettingsState>): DesktopSettingsState {
    const current = readSettings()
    const nextGeminiKey = 'geminiApiKey' in next
      ? String(next.geminiApiKey || '').trim()
      : (current.geminiApiKey || '')
    const merged: DesktopSettingsState = {
      autoScan: typeof next.autoScan === 'boolean' ? next.autoScan : current.autoScan,
      scanRoots: Array.isArray(next.scanRoots)
        ? [...new Set(next.scanRoots.map(r => toTildePath(expandTildePath(String(r)))).filter(Boolean))]
        : current.scanRoots,
      refreshIntervalSec: typeof next.refreshIntervalSec === 'number' && next.refreshIntervalSec >= 0
        ? next.refreshIntervalSec
        : current.refreshIntervalSec,
      ...(nextGeminiKey ? { geminiApiKey: nextGeminiKey } : {}),
    }
    if (merged.scanRoots.length === 0)
      merged.scanRoots = defaultScanRoots()
    writeSecureJson(settingsPath(), merged)
    cachedEnvProfiles = null
    return { ...merged, geminiApiKeySet: Boolean(nextGeminiKey) }
  }

  function readSavedStore(): SavedProfilesFile {
    if (!existsSync(profilesPath()))
      return { activeId: null, profiles: [] }
    try {
      const parsed = JSON.parse(readFileSync(profilesPath(), 'utf8')) as Partial<SavedProfilesFile>
      const profiles = Array.isArray(parsed.profiles)
        ? parsed.profiles.filter(p => p && p.id && p.url && p.readKey)
        : []
      const overrides = parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : undefined
      return { activeId: parsed.activeId ?? null, profiles, ...(overrides ? { overrides } : {}) }
    }
    catch {
      return { activeId: null, profiles: [] }
    }
  }

  function buildSnapshot(forceRescan = false): DiscoverySnapshot {
    const settings = readSettings()
    const saved = readSavedStore()
    const stacksProfiles = readStacksRegistryProfiles(spec, stacksRegistryPath)

    let envProfiles: DiscoveredProfile[] = []
    if (settings.autoScan || forceRescan) {
      const now = Date.now()
      if (!forceRescan && cachedEnvProfiles && now - cachedAt < CACHE_TTL_MS) {
        envProfiles = cachedEnvProfiles
      }
      else if (!forceRescan) {
        const diskCached = readDiskScanCache(settings.scanRoots)
        if (diskCached) {
          envProfiles = diskCached
          cachedEnvProfiles = diskCached
          cachedAt = now
        }
        else {
          envProfiles = scanLocalProjectProfiles(spec, settings.scanRoots)
          cachedEnvProfiles = envProfiles
          cachedAt = now
          writeDiskScanCache(settings.scanRoots, envProfiles)
        }
      }
      else {
        envProfiles = scanLocalProjectProfiles(spec, settings.scanRoots)
        cachedEnvProfiles = envProfiles
        cachedAt = now
        writeDiskScanCache(settings.scanRoots, envProfiles)
      }
    }

    // Merge & deduplicate by (url, project, readKey) so a project in both
    // ~/.config/stacks/hq-desktop.json and ~/Code/Apps/<app>/.env appears once
    // with its localPath attached.
    const merged: DiscoveredProfile[] = []
    const findExisting = (candidate: DiscoveredProfile): DiscoveredProfile | undefined => {
      return merged.find(existing =>
        existing.id === candidate.id
        || (existing.url === candidate.url && existing.readKey === candidate.readKey)
        || (existing.url === candidate.url
          && Boolean(existing.project)
          && existing.project === candidate.project),
      )
    }

    for (const p of saved.profiles) {
      merged.push({ ...p, source: 'saved' })
    }
    for (const p of stacksProfiles) {
      const existing = findExisting(p)
      if (!existing)
        merged.push(p)
    }
    for (const p of envProfiles) {
      const existing = findExisting(p)
      if (existing) {
        if (!existing.localPath && p.localPath)
          existing.localPath = p.localPath
        if (!existing.envFile && p.envFile)
          existing.envFile = p.envFile
      }
      else {
        merged.push(p)
      }
    }

    // Process env fallback
    for (const keyName of spec.readKeyKeys) {
      const readKey = String(process.env[keyName] ?? '').trim()
      if (!readKey)
        continue
      const project = spec.projectKeys?.map(k => String(process.env[k] ?? '').trim()).find(Boolean)
      if (spec.requireProject && !project)
        continue
      const rawUrl = spec.urlKeys.map(k => String(process.env[k] ?? '').trim()).find(Boolean)
      let url = spec.defaultUrl
      try { url = normalizeHostUrl(rawUrl, spec.defaultUrl) } catch {}
      const name = project || spec.defaultName
      const candidate: DiscoveredProfile = {
        id: makeProfileId(spec.service, url, project, name),
        name,
        url,
        readKey,
        ...(project ? { project } : {}),
        source: 'env',
        envFile: 'process.env',
        updatedAt: new Date().toISOString(),
      }
      if (!findExisting(candidate))
        merged.push(candidate)
      break
    }

    const overrides = saved.overrides && typeof saved.overrides === 'object' ? saved.overrides : {}
    for (const item of merged) {
      const ov = overrides[item.id] ?? overrides[`${item.url}|${item.project || ''}`]
      if (!ov)
        continue
      if (ov.localPath)
        item.localPath = ov.localPath
      if (ov.triageToken)
        item.triageToken = ov.triageToken
    }

    const activeProfileId = (saved.activeId && merged.some(p => p.id === saved.activeId))
      ? saved.activeId
      : (merged[0]?.id ?? '')

    return {
      profiles: merged,
      activeProfileId,
      scanRoots: settings.scanRoots,
      autoScan: settings.autoScan,
      refreshIntervalSec: settings.refreshIntervalSec,
      stacksRegistryPath: toTildePath(stacksRegistryPath),
      stacksRegistryExists: existsSync(stacksRegistryPath),
      scannedAt: new Date().toISOString(),
    }
  }

  return async function handleNativeDesktopAgent(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'GET' && url.pathname === '/__desktop/local-projects') {
      return jsonResponse(buildSnapshot(false))
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/local-projects/rescan') {
      return jsonResponse(buildSnapshot(true))
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/local-projects/select') {
      const payload = await request.json().catch(() => null) as { id?: string } | null
      const id = String(payload?.id ?? '').trim()
      if (!id)
        return jsonResponse({ error: 'Profile id is required.' }, 400)
      const snapshot = buildSnapshot(false)
      if (!snapshot.profiles.some(p => p.id === id))
        return jsonResponse({ error: 'Profile not found.' }, 404)
      const saved = readSavedStore()
      saved.activeId = id
      writeSecureJson(profilesPath(), saved)
      return jsonResponse(buildSnapshot(false))
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/local-projects/save') {
      const payload = await request.json().catch(() => null) as {
        url?: string
        readKey?: string
        triageToken?: string
        localPath?: string
        project?: string
        name?: string
      } | null
      const readKey = String(payload?.readKey ?? '').trim()
      const project = String(payload?.project ?? '').trim() || undefined
      const triageToken = String(payload?.triageToken ?? '').trim() || undefined
      const localPath = String(payload?.localPath ?? '').trim() || undefined
      if (!readKey)
        return jsonResponse({ error: 'Read key is required.' }, 400)
      if (spec.requireProject && !project)
        return jsonResponse({ error: 'Project ID is required.' }, 400)
      let host: string
      try {
        host = normalizeHostUrl(payload?.url, spec.defaultUrl)
      }
      catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Invalid URL.' }, 400)
      }
      const name = String(payload?.name ?? '').trim() || project || spec.defaultName
      const id = makeProfileId(spec.service, host, project, name)
      const saved = readSavedStore()
      const idx = saved.profiles.findIndex(p => p.id === id || (p.url === host && (p.project || '') === (project || '')))
      const prev = idx >= 0 ? saved.profiles[idx] : undefined
      const entry = {
        id,
        name,
        url: host,
        readKey,
        ...(triageToken ? { triageToken } : (prev?.triageToken ? { triageToken: prev.triageToken } : {})),
        ...(localPath ? { localPath: toTildePath(expandTildePath(localPath)) } : (prev?.localPath ? { localPath: prev.localPath } : {})),
        ...(project ? { project } : {}),
        updatedAt: new Date().toISOString(),
      }
      if (idx >= 0)
        saved.profiles[idx] = entry
      else
        saved.profiles.push(entry)
      saved.activeId = entry.id
      writeSecureJson(profilesPath(), saved)
      return jsonResponse({ ok: true, profile: { ...entry, source: 'saved' }, snapshot: buildSnapshot(false) })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/local-projects/override') {
      const payload = await request.json().catch(() => null) as {
        id?: string
        url?: string
        project?: string
        localPath?: string | null
        triageToken?: string | null
      } | null
      const id = String(payload?.id ?? '').trim()
      if (!id)
        return jsonResponse({ error: 'Profile id is required.' }, 400)
      const saved = readSavedStore()
      saved.overrides = saved.overrides && typeof saved.overrides === 'object' ? saved.overrides : {}
      const key = id
      const next = { ...(saved.overrides[key] ?? {}) }
      if ('localPath' in (payload ?? {})) {
        const cleanPath = String(payload?.localPath ?? '').trim()
        if (cleanPath)
          next.localPath = toTildePath(expandTildePath(cleanPath))
        else
          delete next.localPath
      }
      if ('triageToken' in (payload ?? {})) {
        const cleanTok = String(payload?.triageToken ?? '').trim()
        if (cleanTok)
          next.triageToken = cleanTok
        else
          delete next.triageToken
      }
      if (next.localPath || next.triageToken)
        saved.overrides[key] = next
      else
        delete saved.overrides[key]
      writeSecureJson(profilesPath(), saved)
      return jsonResponse({ ok: true, snapshot: buildSnapshot(false) })
    }

    if (request.method === 'DELETE' && url.pathname === '/__desktop/local-projects') {
      const targetId = url.searchParams.get('id')?.trim() || ''
      const saved = readSavedStore()
      if (targetId) {
        saved.profiles = saved.profiles.filter(p => p.id !== targetId)
        if (saved.activeId === targetId)
          saved.activeId = saved.profiles[0]?.id ?? null
        writeSecureJson(profilesPath(), saved)
      }
      return jsonResponse({ ok: true, snapshot: buildSnapshot(false) })
    }

    if (request.method === 'GET' && url.pathname === '/__desktop/settings') {
      const s = readSettings()
      return jsonResponse({
        autoScan: s.autoScan,
        scanRoots: s.scanRoots,
        refreshIntervalSec: s.refreshIntervalSec,
        geminiApiKeySet: Boolean(s.geminiApiKey),
      })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/settings') {
      const payload = await request.json().catch(() => null) as Partial<DesktopSettingsState> & { resetRoots?: boolean } | null
      const next = writeSettings({
        ...(typeof payload?.autoScan === 'boolean' ? { autoScan: payload.autoScan } : {}),
        ...(payload?.resetRoots ? { scanRoots: defaultScanRoots() } : (Array.isArray(payload?.scanRoots) ? { scanRoots: payload.scanRoots } : {})),
        ...(typeof payload?.refreshIntervalSec === 'number' ? { refreshIntervalSec: payload.refreshIntervalSec } : {}),
        ...(payload && 'geminiApiKey' in payload ? { geminiApiKey: payload.geminiApiKey } : {}),
      })
      const safeSettings = {
        autoScan: next.autoScan,
        scanRoots: next.scanRoots,
        refreshIntervalSec: next.refreshIntervalSec,
        geminiApiKeySet: Boolean(next.geminiApiKey),
      }
      if (payload && 'geminiApiKey' in payload)
        detectLocalCapabilities(true, next.geminiApiKey)
      return jsonResponse({ ok: true, settings: safeSettings, snapshot: buildSnapshot(Boolean(payload?.resetRoots || Array.isArray(payload?.scanRoots))) })
    }

    if (request.method === 'GET' && url.pathname === '/__desktop/capabilities') {
      const s = readSettings()
      return jsonResponse(detectLocalCapabilities(false, s.geminiApiKey))
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/ai/council/start') {
      const payload = await request.json().catch(() => null) as {
        issueId?: string
        issueTitle?: string
        contextPrompt?: string
        localPath?: string
        proposer?: AiCouncilProvider
        reviewers?: AiCouncilProvider[]
        models?: Partial<Record<AiCouncilProvider, string>>
        maxRounds?: number
      } | null
      const contextPrompt = String(payload?.contextPrompt ?? '').trim()
      if (!contextPrompt)
        return jsonResponse({ ok: false, error: 'contextPrompt is required.' }, 400)
      const s = readSettings()
      const session = council.start({
        issueId: String(payload?.issueId ?? ''),
        issueTitle: String(payload?.issueTitle ?? 'Issue'),
        contextPrompt,
        localPath: payload?.localPath,
        allowedRoots: readAllowedRootsFast(),
        proposer: payload?.proposer,
        reviewers: payload?.reviewers,
        models: payload?.models,
        maxRounds: payload?.maxRounds,
        geminiApiKey: s.geminiApiKey,
      })
      return jsonResponse({ ok: true, session })
    }

    const councilReplyMatch = url.pathname.match(/^\/__desktop\/ai\/council\/([^/]+)\/reply$/)
    if (request.method === 'POST' && councilReplyMatch) {
      const id = decodeURIComponent(councilReplyMatch[1]!)
      const payload = await request.json().catch(() => null) as {
        turnId?: string
        provider?: AiCouncilProvider | 'user'
        content?: string
      } | null
      const content = String(payload?.content ?? '').trim()
      if (!content)
        return jsonResponse({ ok: false, error: 'Reply content is required.' }, 400)
      const session = council.submitReply(id, {
        turnId: payload?.turnId,
        provider: payload?.provider,
        content,
      })
      if (!session)
        return jsonResponse({ ok: false, error: 'Council session not found.' }, 404)
      return jsonResponse({ ok: true, session })
    }

    const councilCancelMatch = url.pathname.match(/^\/__desktop\/ai\/council\/([^/]+)\/cancel$/)
    if (request.method === 'POST' && councilCancelMatch) {
      const id = decodeURIComponent(councilCancelMatch[1]!)
      const session = council.cancel(id)
      if (!session)
        return jsonResponse({ ok: false, error: 'Council session not found.' }, 404)
      return jsonResponse({ ok: true, session })
    }

    const councilGetMatch = url.pathname.match(/^\/__desktop\/ai\/council\/([^/]+)$/)
    if (request.method === 'GET' && councilGetMatch) {
      const id = decodeURIComponent(councilGetMatch[1]!)
      const session = council.get(id)
      if (!session)
        return jsonResponse({ ok: false, error: 'Council session not found.' }, 404)
      return jsonResponse({ ok: true, session })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/ai/launch') {
      const payload = await request.json().catch(() => null) as {
        tool?: AiCliTool
        prompt?: string
        model?: string
        localPath?: string
      } | null
      const tool: AiCliTool = payload?.tool === 'codex' ? 'codex' : (payload?.tool === 'agy' ? 'agy' : 'claude')
      const prompt = String(payload?.prompt ?? '').trim()
      if (!prompt)
        return jsonResponse({ ok: false, error: 'prompt is required.' }, 400)
      const result = launchAiCliInTerminal({
        tool,
        prompt,
        model: payload?.model,
        localPath: payload?.localPath,
        allowedRoots: readAllowedRootsFast(),
      })
      return jsonResponse(result, result.ok ? 200 : 400)
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/source/commit') {
      const payload = await request.json().catch(() => null) as {
        file?: string
        hash?: string
        localPath?: string
        maxLines?: number
      } | null
      const file = String(payload?.file ?? '').trim()
      const hash = String(payload?.hash ?? '').trim()
      if (!file || !hash)
        return jsonResponse({ found: false, error: 'file and hash are required.' }, 400)
      const commit = await readGitCommitDiffAsync({
        file,
        hash,
        localPath: payload?.localPath,
        maxLines: payload?.maxLines,
        allowedRoots: readAllowedRootsFast(),
      })
      if (!commit)
        return jsonResponse({ found: false }, 404)
      return jsonResponse({ found: true, commit })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/source/snippet') {
      const payload = await request.json().catch(() => null) as { file?: string, line?: number, localPath?: string, contextLines?: number } | null
      const file = String(payload?.file ?? '').trim()
      if (!file)
        return jsonResponse({ error: 'file is required.' }, 400)
      const snippet = await readLocalSourceSnippetAsync({
        file,
        line: Number(payload?.line ?? 1) || 1,
        localPath: payload?.localPath,
        contextLines: payload?.contextLines,
        allowedRoots: readAllowedRootsFast(),
      })
      if (!snippet)
        return jsonResponse({ found: false }, 404)
      return jsonResponse({ found: true, snippet })
    }

    if (request.method === 'POST' && url.pathname === '/__desktop/editor/open') {
      const payload = await request.json().catch(() => null) as {
        editor?: PreferredEditor
        customCommand?: string
        file?: string
        line?: number | string | null
        col?: number | string | null
        localPath?: string
      } | null
      const file = String(payload?.file ?? '').trim()
      if (!file)
        return jsonResponse({ error: 'file is required.' }, 400)
      const result = openLocalSourceInEditor({
        editor: payload?.editor,
        customCommand: payload?.customCommand,
        file,
        line: payload?.line,
        col: payload?.col,
        localPath: payload?.localPath,
        allowedRoots: readAllowedRootsFast(),
      })
      return jsonResponse(result, result.ok ? 200 : 404)
    }

    return jsonResponse({ error: 'not_found' }, 404)
  }
}
