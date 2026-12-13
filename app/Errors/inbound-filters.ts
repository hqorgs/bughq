/**
 * Server-side inbound filters, custom fingerprint rules, configurable PII
 * scrubbing, dynamic sampling, and spike protection for BugHQ ingest.
 *
 * Mirrors Sentry's Inbound Data Filters + Custom Grouping + Data Scrubbing +
 * Spike Protection while staying 100% pure and fast on the hot ingest path.
 */

export interface CustomFingerprintRule {
  id?: string
  matchType?: string
  matchMessage?: string
  matchCulprit?: string
  matchEnvironment?: string
  matchLevel?: string
  fingerprint: string[]
}

export interface ServerPiiRules {
  scrubEmails?: boolean
  scrubCreditCards?: boolean
  scrubSsns?: boolean
  scrubIpAddresses?: boolean
  scrubFields?: string[]
  customPatterns?: string[]
}

export interface ProjectIngestRules {
  dropBots: boolean
  dropBrowserExtensions: boolean
  dropLocalhost: boolean
  dropLegacyBrowsers: boolean
  ignoredMessages: string[]
  ignoredUrls: string[]
  ignoredReleases: string[]
  sampleRate: number
  spikeMaxPerMinute: number
  fingerprintRules: CustomFingerprintRule[]
  piiRules: ServerPiiRules
}

export interface InboundFilterInput {
  errorType: string
  message: string
  stack?: string
  url?: string | null
  userAgent?: string | null
  release?: string | null
  environment?: string | null
  level?: string | null
  culprit?: string | null
}

export type InboundFilterDecision =
  | { allowed: true }
  | {
    allowed: false
    reason:
      | 'bot'
      | 'browser_extension'
      | 'localhost'
      | 'legacy_browser'
      | 'ignored_message'
      | 'ignored_url'
      | 'ignored_release'
      | 'sampled_out'
      | 'spike_protection'
  }

const BOT_UA_RE = /\b(?:googlebot|bingbot|yandexbot|baiduspider|duckduckbot|slurp|facebookexternalhit|twitterbot|linkedinbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|headlesschrome|phantomjs|uptimerobot|pingdom)\b/i
const EXTENSION_RE = /(?:chrome-extension|moz-extension|safari-extension|safari-web-extension|ms-browser-extension):\/\//i
const LOCALHOST_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i
const LEGACY_BROWSER_RE = /(?:MSIE\s+[1-9]|Trident\/[4-7]\.|Opera\/9\.|Android\s+[2-4]\.|Safari\/53[0-7]\.)/i

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const CREDIT_CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g

export const DEFAULT_INGEST_RULES: ProjectIngestRules = {
  dropBots: false,
  dropBrowserExtensions: false,
  dropLocalhost: false,
  dropLegacyBrowsers: false,
  ignoredMessages: [],
  ignoredUrls: [],
  ignoredReleases: [],
  sampleRate: 1,
  spikeMaxPerMinute: 0,
  fingerprintRules: [],
  piiRules: {},
}

function cleanStringArray(value: unknown, maxItems = 40, maxLen = 200): string[] {
  if (!Array.isArray(value))
    return []
  return value
    .map(v => String(v ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems)
}

function safeRegex(pattern: string): RegExp | null {
  const trimmed = pattern.trim()
  if (!trimmed || trimmed.length > 200)
    return null
  // Reject classic catastrophic backtracking nesting `(a+)+`, `(.*)*`
  if (/\([^)]*[+*][^)]*\)[+*]/.test(trimmed))
    return null
  try {
    return new RegExp(trimmed, 'i')
  }
  catch {
    return null
  }
}

export function parseProjectIngestRules(raw: unknown): ProjectIngestRules {
  let obj: Record<string, unknown> | null = null
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        obj = parsed as Record<string, unknown>
    }
    catch {}
  }
  else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>
  }
  if (!obj)
    return { ...DEFAULT_INGEST_RULES }

  const rawRate = Number(obj.sampleRate ?? obj.sample_rate ?? 1)
  const sampleRate = Number.isFinite(rawRate) ? Math.min(1, Math.max(0, rawRate)) : 1
  const rawSpike = Number(obj.spikeMaxPerMinute ?? obj.spike_max_per_minute ?? 0)
  const spikeMaxPerMinute = Number.isFinite(rawSpike) && rawSpike > 0 ? Math.min(100_000, Math.floor(rawSpike)) : 0

  const rawFpRules = Array.isArray(obj.fingerprintRules ?? obj.fingerprint_rules)
    ? (obj.fingerprintRules ?? obj.fingerprint_rules) as Array<Record<string, unknown>>
    : []
  const fingerprintRules: CustomFingerprintRule[] = []
  for (const r of rawFpRules.slice(0, 30)) {
    if (!r || typeof r !== 'object')
      continue
    const fp = cleanStringArray(r.fingerprint, 8, 120)
    if (fp.length === 0)
      continue
    fingerprintRules.push({
      ...(r.id ? { id: String(r.id).slice(0, 48) } : {}),
      ...(r.matchType ? { matchType: String(r.matchType).trim().slice(0, 120) } : {}),
      ...(r.matchMessage ? { matchMessage: String(r.matchMessage).trim().slice(0, 200) } : {}),
      ...(r.matchCulprit ? { matchCulprit: String(r.matchCulprit).trim().slice(0, 200) } : {}),
      ...(r.matchEnvironment ? { matchEnvironment: String(r.matchEnvironment).trim().slice(0, 64) } : {}),
      ...(r.matchLevel ? { matchLevel: String(r.matchLevel).trim().slice(0, 32) } : {}),
      fingerprint: fp,
    })
  }

  const rawPii = (obj.piiRules ?? obj.pii_rules) as Record<string, unknown> | undefined
  const piiRules: ServerPiiRules = rawPii && typeof rawPii === 'object' && !Array.isArray(rawPii)
    ? {
        scrubEmails: Boolean(rawPii.scrubEmails ?? rawPii.scrub_emails),
        scrubCreditCards: Boolean(rawPii.scrubCreditCards ?? rawPii.scrub_credit_cards),
        scrubSsns: Boolean(rawPii.scrubSsns ?? rawPii.scrub_ssns),
        scrubIpAddresses: Boolean(rawPii.scrubIpAddresses ?? rawPii.scrub_ip_addresses),
        scrubFields: cleanStringArray(rawPii.scrubFields ?? rawPii.scrub_fields, 40, 64),
        customPatterns: cleanStringArray(rawPii.customPatterns ?? rawPii.custom_patterns, 20, 160),
      }
    : {}

  return {
    dropBots: Boolean(obj.dropBots ?? obj.drop_bots),
    dropBrowserExtensions: Boolean(obj.dropBrowserExtensions ?? obj.drop_browser_extensions),
    dropLocalhost: Boolean(obj.dropLocalhost ?? obj.drop_localhost),
    dropLegacyBrowsers: Boolean(obj.dropLegacyBrowsers ?? obj.drop_legacy_browsers),
    ignoredMessages: cleanStringArray(obj.ignoredMessages ?? obj.ignored_messages),
    ignoredUrls: cleanStringArray(obj.ignoredUrls ?? obj.ignored_urls),
    ignoredReleases: cleanStringArray(obj.ignoredReleases ?? obj.ignored_releases),
    sampleRate,
    spikeMaxPerMinute,
    fingerprintRules,
    piiRules,
  }
}

function matchesPattern(haystack: string, pattern: string): boolean {
  const re = safeRegex(pattern)
  if (re)
    return re.test(haystack)
  return haystack.toLowerCase().includes(pattern.toLowerCase())
}

/** Evaluate inbound filters + dynamic sampling BEFORE metering quota. */
export function evaluateInboundFilter(
  rules: ProjectIngestRules,
  event: InboundFilterInput,
  randomValue = Math.random(),
): InboundFilterDecision {
  const ua = String(event.userAgent ?? '')
  const url = String(event.url ?? '')
  const stack = String(event.stack ?? '')
  const msg = String(event.message ?? '')
  const rel = String(event.release ?? '')

  if (rules.dropBots && ua && BOT_UA_RE.test(ua))
    return { allowed: false, reason: 'bot' }
  if (rules.dropLegacyBrowsers && ua && LEGACY_BROWSER_RE.test(ua))
    return { allowed: false, reason: 'legacy_browser' }
  if (rules.dropBrowserExtensions && (EXTENSION_RE.test(url) || EXTENSION_RE.test(stack)))
    return { allowed: false, reason: 'browser_extension' }
  if (rules.dropLocalhost && url && LOCALHOST_RE.test(url))
    return { allowed: false, reason: 'localhost' }

  for (const pattern of rules.ignoredMessages) {
    if (matchesPattern(`${event.errorType}: ${msg}`, pattern))
      return { allowed: false, reason: 'ignored_message' }
  }
  for (const pattern of rules.ignoredUrls) {
    if (url && matchesPattern(url, pattern))
      return { allowed: false, reason: 'ignored_url' }
  }
  for (const pattern of rules.ignoredReleases) {
    if (rel && matchesPattern(rel, pattern))
      return { allowed: false, reason: 'ignored_release' }
  }

  if (rules.sampleRate < 1 && randomValue >= rules.sampleRate)
    return { allowed: false, reason: 'sampled_out' }

  return { allowed: true }
}

/** Match custom server-side fingerprint rules, expanding `{{ type }}`, `{{ culprit }}`, `{{ environment }}`. */
export function evaluateFingerprintRules(
  rules: ProjectIngestRules,
  event: InboundFilterInput,
): string[] | null {
  for (const rule of rules.fingerprintRules) {
    if (rule.matchType && !matchesPattern(event.errorType, rule.matchType))
      continue
    if (rule.matchMessage && !matchesPattern(event.message, rule.matchMessage))
      continue
    if (rule.matchCulprit && !matchesPattern(String(event.culprit ?? event.stack ?? ''), rule.matchCulprit))
      continue
    if (rule.matchEnvironment && String(event.environment ?? '').toLowerCase() !== rule.matchEnvironment.toLowerCase())
      continue
    if (rule.matchLevel && String(event.level ?? '').toLowerCase() !== rule.matchLevel.toLowerCase())
      continue
    return rule.fingerprint.map(part =>
      part
        .replace(/\{\{\s*type\s*\}\}/gi, event.errorType)
        .replace(/\{\{\s*culprit\s*\}\}/gi, String(event.culprit ?? ''))
        .replace(/\{\{\s*environment\s*\}\}/gi, String(event.environment ?? 'production'))
        .replace(/\{\{\s*release\s*\}\}/gi, String(event.release ?? '')),
    )
  }
  return null
}

function luhnValid(digits: string): boolean {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i])
    if (double) {
      n *= 2
      if (n > 9)
        n -= 9
    }
    sum += n
    double = !double
  }
  return sum % 10 === 0
}

export function scrubStringWithPiiRules(text: string, pii: ServerPiiRules): string {
  if (!text)
    return text
  let out = text
  if (pii.scrubEmails)
    out = out.replace(EMAIL_RE, '[email-redacted]')
  if (pii.scrubSsns)
    out = out.replace(SSN_RE, '[ssn-redacted]')
  if (pii.scrubCreditCards) {
    out = out.replace(CREDIT_CARD_RE, (match) => {
      const digits = match.replace(/\D/g, '')
      return digits.length >= 13 && digits.length <= 19 && luhnValid(digits) ? '[card-redacted]' : match
    })
  }
  if (pii.scrubIpAddresses)
    out = out.replace(IPV4_RE, '[ip-redacted]')
  for (const pat of pii.customPatterns ?? []) {
    const re = safeRegex(pat)
    if (re)
      out = out.replace(new RegExp(re.source, 'gi'), '[redacted]')
  }
  return out
}

export function applyServerPiiRules<T>(value: T, pii: ServerPiiRules, depth = 0): T {
  const hasAny = Boolean(
    pii.scrubEmails
    || pii.scrubCreditCards
    || pii.scrubSsns
    || pii.scrubIpAddresses
    || (pii.scrubFields && pii.scrubFields.length > 0)
    || (pii.customPatterns && pii.customPatterns.length > 0),
  )
  if (!hasAny || value == null)
    return value
  if (typeof value === 'string')
    return scrubStringWithPiiRules(value, pii) as T
  if (typeof value !== 'object' || depth >= 6)
    return value
  if (Array.isArray(value))
    return value.map(item => applyServerPiiRules(item, pii, depth + 1)) as T

  const fieldSet = new Set((pii.scrubFields ?? []).map(f => f.toLowerCase()))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (fieldSet.has(k.toLowerCase()))
      out[k] = '[redacted]'
    else
      out[k] = applyServerPiiRules(v, pii, depth + 1)
  }
  return out as T
}

// Per-project 60-second spike protection buckets
const spikeBuckets = new Map<string, { windowStart: number, count: number }>()

export function checkSpikeProtection(projectId: string, maxPerMinute: number, nowMs = Date.now()): boolean {
  if (!maxPerMinute || maxPerMinute <= 0)
    return true
  const cur = spikeBuckets.get(projectId)
  if (!cur || nowMs - cur.windowStart >= 60_000) {
    spikeBuckets.set(projectId, { windowStart: nowMs, count: 1 })
    return true
  }
  if (cur.count >= maxPerMinute)
    return false
  cur.count += 1
  return true
}

export function resetSpikeProtection(): void {
  spikeBuckets.clear()
}
