/**
 * Drop-in Sentry DSN, Store API (`/api/{projectId}/store/`), and Envelope API
 * (`/api/{projectId}/envelope/`) parser & normalizer for BugHQ.
 *
 * Allows any application using official Sentry SDKs (`@sentry/browser`,
 * `@sentry/node`, `sentry-sdk`, `sentry-go`, `sentry-rust`, `sentry-cocoa`,
 * `sentry-android`, `sentry-php`, `sentry-ruby`) to point its DSN straight at
 * BugHQ (`https://<ingest_key>@bughq.org/<project_id>`) with zero code changes.
 */

import { clip, MAX_MESSAGE, MAX_STACK } from './payload'
import type { SessionStatus, SessionUpdate } from '../Releases/health'

export interface SentryEnvelopeHeader {
  event_id?: string
  dsn?: string
  sent_at?: string
  sdk?: { name?: string, version?: string }
  trace?: Record<string, unknown>
  [key: string]: unknown
}

export interface SentryEnvelopeItemHeader {
  type: string
  length?: number
  content_type?: string
  filename?: string
  attachment_type?: string
  [key: string]: unknown
}

export interface SentryEnvelopeItem {
  header: SentryEnvelopeItemHeader
  payload: Uint8Array
  json: Record<string, any> | null
  text: string
}

export interface ParsedSentryEnvelope {
  header: SentryEnvelopeHeader
  items: SentryEnvelopeItem[]
}

const MAX_ENVELOPE_ITEMS = 64

/** Build a drop-in Sentry-compatible DSN pointing at this BugHQ server. */
export function buildSentryDsn(origin: string, ingestKey: string, projectId: string): string {
  const cleanOrigin = String(origin || 'https://bughq.org').trim().replace(/\/+$/, '')
  try {
    const parsed = new URL(cleanOrigin)
    return `${parsed.protocol}//${encodeURIComponent(ingestKey)}@${parsed.host}/${encodeURIComponent(projectId)}`
  }
  catch {
    return `https://${encodeURIComponent(ingestKey)}@bughq.org/${encodeURIComponent(projectId)}`
  }
}

/** Extract the public Sentry key (`sentry_key`) from header, query string, Basic auth, or envelope DSN. */
export function extractSentryKey(input: {
  headers?: { get: (name: string) => string | null } | null
  url?: string
  dsn?: string | null
}): string | null {
  const headers = input.headers
  const sentryAuth = String(headers?.get('x-sentry-auth') ?? '')
  if (sentryAuth) {
    const match = sentryAuth.match(/\bsentry_key=([^,\s]+)/i)
    if (match?.[1])
      return decodeURIComponent(match[1].trim())
  }

  const ownKey = headers?.get('x-bughq-key')
  if (ownKey && ownKey.trim())
    return ownKey.trim()

  const auth = String(headers?.get('authorization') ?? '').trim()
  if (/^basic\s+/i.test(auth)) {
    try {
      const decoded = Buffer.from(auth.replace(/^basic\s+/i, '').trim(), 'base64').toString('utf8')
      const user = decoded.split(':')[0]?.trim()
      if (user)
        return user
    }
    catch {}
  }
  else if (/^bearer\s+/i.test(auth)) {
    const tok = auth.replace(/^bearer\s+/i, '').trim()
    if (tok)
      return tok
  }

  if (input.url) {
    try {
      const parsed = new URL(input.url, 'https://bughq.org')
      const qk = parsed.searchParams.get('sentry_key')
      if (qk && qk.trim())
        return qk.trim()
    }
    catch {}
  }

  if (input.dsn) {
    try {
      const parsed = new URL(input.dsn)
      if (parsed.username)
        return decodeURIComponent(parsed.username)
    }
    catch {}
  }

  return null
}

function findNewline(bytes: Uint8Array, offset: number): number {
  for (let i = offset; i < bytes.length; i++) {
    if (bytes[i] === 0x0A)
      return i
  }
  return -1
}

function tryParseJsonObject(text: string): Record<string, any> | null {
  const trimmed = text.trim()
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('[')))
    return null
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' ? parsed : null
  }
  catch {
    return null
  }
}

/**
 * Parse a binary-safe Sentry Envelope (`application/x-sentry-envelope` or NDJSON).
 * Respects explicit `length` byte counts in item headers so binary attachments and
 * multi-line JSON payloads never split mid-item.
 */
export function parseSentryEnvelope(raw: Uint8Array | string): ParsedSentryEnvelope | null {
  const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw
  if (bytes.length === 0)
    return null

  const decoder = new TextDecoder('utf-8', { fatal: false })
  const firstNl = findNewline(bytes, 0)
  const headerSlice = firstNl === -1 ? bytes : bytes.subarray(0, firstNl)
  const headerJson = tryParseJsonObject(decoder.decode(headerSlice))
  if (!headerJson || Array.isArray(headerJson))
    return null

  const items: SentryEnvelopeItem[] = []
  let pos = firstNl === -1 ? bytes.length : firstNl + 1

  while (pos < bytes.length && items.length < MAX_ENVELOPE_ITEMS) {
    // Skip empty separator newlines
    while (pos < bytes.length && (bytes[pos] === 0x0A || bytes[pos] === 0x0D))
      pos++
    if (pos >= bytes.length)
      break

    const itemHeaderEnd = findNewline(bytes, pos)
    const itemHeaderSlice = itemHeaderEnd === -1 ? bytes.subarray(pos) : bytes.subarray(pos, itemHeaderEnd)
    const itemHeader = tryParseJsonObject(decoder.decode(itemHeaderSlice))
    if (!itemHeader || Array.isArray(itemHeader) || typeof itemHeader.type !== 'string')
      break

    pos = itemHeaderEnd === -1 ? bytes.length : itemHeaderEnd + 1

    let payload: Uint8Array
    const declaredLen = typeof itemHeader.length === 'number' && Number.isFinite(itemHeader.length) && itemHeader.length >= 0
      ? Math.floor(itemHeader.length)
      : null

    if (declaredLen !== null) {
      const end = Math.min(bytes.length, pos + declaredLen)
      payload = bytes.subarray(pos, end)
      pos = end
      if (pos < bytes.length && bytes[pos] === 0x0D)
        pos++
      if (pos < bytes.length && bytes[pos] === 0x0A)
        pos++
    }
    else {
      const payloadEnd = findNewline(bytes, pos)
      payload = payloadEnd === -1 ? bytes.subarray(pos) : bytes.subarray(pos, payloadEnd)
      pos = payloadEnd === -1 ? bytes.length : payloadEnd + 1
    }

    const isBinary = itemHeader.type === 'attachment' && itemHeader.content_type && !/^text\/|json|xml/i.test(String(itemHeader.content_type))
    const text = isBinary ? '' : decoder.decode(payload)
    const json = isBinary ? null : tryParseJsonObject(text)

    items.push({
      header: itemHeader as SentryEnvelopeItemHeader,
      payload,
      json,
      text,
    })
  }

  return {
    header: headerJson as SentryEnvelopeHeader,
    items,
  }
}

function normalizeSentryTags(rawTags: unknown): Record<string, string> | undefined {
  if (!rawTags)
    return undefined
  const out: Record<string, string> = {}
  if (Array.isArray(rawTags)) {
    for (const entry of rawTags) {
      if (Array.isArray(entry) && entry.length >= 2 && entry[0] != null)
        out[String(entry[0])] = String(entry[1] ?? '')
    }
  }
  else if (typeof rawTags === 'object') {
    for (const [k, v] of Object.entries(rawTags as Record<string, unknown>)) {
      if (k && v != null)
        out[k] = String(v)
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function normalizeSentryBreadcrumbs(raw: unknown): Array<Record<string, unknown>> | undefined {
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray((raw as any).values) ? (raw as any).values : null)
  if (!list || list.length === 0)
    return undefined
  return list.map((b: any) => ({
    category: String(b?.category || b?.type || 'default'),
    message: String(b?.message || (b?.data ? JSON.stringify(b.data).slice(0, 200) : '')),
    level: String(b?.level || 'info'),
    timestamp: typeof b?.timestamp === 'number'
      ? new Date(b.timestamp > 1e12 ? b.timestamp : b.timestamp * 1000).toISOString()
      : (b?.timestamp ? String(b.timestamp) : undefined),
    ...(b?.data && typeof b.data === 'object' ? { data: b.data } : {}),
  }))
}

function renderSentryExceptionStack(exceptions: Array<Record<string, any>>): string {
  const blocks: string[] = []
  // Sentry orders chained exceptions outermost-last; show the primary exception first
  const ordered = [...exceptions].reverse()
  ordered.forEach((ex, idx) => {
    const type = String(ex?.type || 'Error').trim() || 'Error'
    const val = String(ex?.value || '').trim()
    const prefix = idx === 0 ? '' : 'Caused by: '
    const lines: string[] = [`${prefix}${val ? `${type}: ${val}` : type}`]
    const frames = Array.isArray(ex?.stacktrace?.frames) ? [...ex.stacktrace.frames].reverse() : []
    for (const fr of frames) {
      const fn = String(fr?.function || '<anonymous>').trim() || '<anonymous>'
      const file = String(fr?.abs_path || fr?.filename || fr?.module || 'unknown').trim()
      const line = fr?.lineno != null ? `:${fr.lineno}` : ''
      const col = fr?.colno != null ? `:${fr.colno}` : ''
      lines.push(`    at ${fn} (${file}${line}${col})`)
    }
    blocks.push(lines.join('\n'))
  })
  return blocks.join('\n')
}

function normalizeSentryLevel(raw: unknown): string {
  const v = String(raw || 'error').toLowerCase().trim()
  if (v === 'fatal' || v === 'error' || v === 'warning' || v === 'info' || v === 'debug')
    return v
  if (v === 'warn')
    return 'warning'
  return 'error'
}

/**
 * Convert a Sentry Event payload (from `/store/` or an envelope `event` item)
 * into BugHQ's standard ingest body + parsed envelope so it flows cleanly through
 * BugHQ's inbound filters, symbolication, fingerprinting, alerting, and storage.
 */
export function normalizeSentryEvent(
  event: Record<string, any>,
  envelopeHeader?: SentryEnvelopeHeader | null,
): {
  eventId: string
  body: Record<string, any>
  parsed: { errorType: string, message: string, stack?: string, fingerprintParts: string[] | null }
} {
  const eventId = String(event.event_id || envelopeHeader?.event_id || globalThis.crypto.randomUUID().replace(/-/g, ''))
  const exceptions = Array.isArray(event?.exception?.values)
    ? event.exception.values as Array<Record<string, any>>
    : (Array.isArray(event?.exception) ? event.exception as Array<Record<string, any>> : [])
  const primaryEx = exceptions.length > 0 ? exceptions[exceptions.length - 1] : null

  const rawMessage = typeof event.message === 'string'
    ? event.message
    : (typeof event.message?.formatted === 'string'
        ? event.message.formatted
        : (typeof event.message?.message === 'string'
            ? event.message.message
            : (typeof event.logentry?.formatted === 'string'
                ? event.logentry.formatted
                : (typeof event.logentry?.message === 'string' ? event.logentry.message : ''))))

  const errorType = clip(String(primaryEx?.type || event.type || 'Error').trim() || 'Error', 255)
  const message = clip(String(primaryEx?.value || rawMessage || errorType).trim() || errorType, MAX_MESSAGE)
  const stack = exceptions.length > 0 ? clip(renderSentryExceptionStack(exceptions), MAX_STACK) : undefined

  const contexts: Record<string, any> = event.contexts && typeof event.contexts === 'object' ? { ...event.contexts } : {}
  if (event.request && typeof event.request === 'object' && !contexts.request)
    contexts.request = event.request

  const traceId = String(
    contexts?.trace?.trace_id
    || envelopeHeader?.trace?.trace_id
    || '',
  ).trim() || undefined

  const browserCtx = contexts.browser
  const osCtx = contexts.os
  const runtimeCtx = contexts.runtime
  const browser = browserCtx?.name ? `${browserCtx.name}${browserCtx.version ? ` ${browserCtx.version}` : ''}` : undefined
  const os = osCtx?.name ? `${osCtx.name}${osCtx.version ? ` ${osCtx.version}` : ''}` : undefined
  const framework = runtimeCtx?.name ? `${runtimeCtx.name}${runtimeCtx.version ? ` ${runtimeCtx.version}` : ''}` : (typeof event.platform === 'string' ? event.platform : undefined)
  const url = typeof event.request?.url === 'string'
    ? event.request.url
    : (typeof event.tags?.url === 'string' ? event.tags.url : undefined)

  const fingerprintParts = Array.isArray(event.fingerprint) && event.fingerprint.length > 0
    ? event.fingerprint.map((p: unknown) => String(p)).filter(p => p && p !== '{{ default }}')
    : null

  const body: Record<string, any> = {
    type: errorType,
    message,
    ...(stack ? { stack } : {}),
    level: normalizeSentryLevel(event.level),
    environment: typeof event.environment === 'string' && event.environment.trim() ? event.environment.trim() : 'production',
    ...(typeof event.release === 'string' && event.release.trim() ? { release: event.release.trim() } : {}),
    ...(typeof event.platform === 'string' && event.platform.trim() ? { platform: event.platform.trim() } : {}),
    ...(url ? { url } : {}),
    ...(browser ? { browser } : {}),
    ...(os ? { os } : {}),
    ...(framework ? { framework } : {}),
    ...(traceId ? { traceId } : {}),
    ...(event.user && typeof event.user === 'object' ? { user: event.user } : {}),
    ...(event.extra && typeof event.extra === 'object' ? { extra: event.extra } : {}),
    ...(Object.keys(contexts).length > 0 ? { contexts } : {}),
    ...(normalizeSentryTags(event.tags) ? { tags: normalizeSentryTags(event.tags) } : {}),
    ...(normalizeSentryBreadcrumbs(event.breadcrumbs) ? { breadcrumbs: normalizeSentryBreadcrumbs(event.breadcrumbs) } : {}),
    ...(event.sdk || envelopeHeader?.sdk ? { sdk: event.sdk ?? envelopeHeader?.sdk } : {}),
    ...(event.timestamp ? { timestamp: typeof event.timestamp === 'number' ? new Date(event.timestamp > 1e12 ? event.timestamp : event.timestamp * 1000).toISOString() : String(event.timestamp) } : {}),
  }

  return {
    eventId,
    body,
    parsed: {
      errorType,
      message,
      stack,
      fingerprintParts: fingerprintParts && fingerprintParts.length > 0 ? fingerprintParts : null,
    },
  }
}

/** Convert a Sentry Envelope `session` item into BugHQ's `SessionUpdate` shape. */
export function normalizeSentrySession(raw: Record<string, any>, now = new Date()): SessionUpdate | null {
  const id = String(raw?.sid || raw?.id || '').trim().slice(0, 64)
  if (!/^[\w-]{8,64}$/.test(id))
    return null
  const rawStatus = String(raw?.status || 'ok').toLowerCase()
  const status: SessionStatus = rawStatus === 'crashed'
    ? 'crashed'
    : rawStatus === 'abnormal'
      ? 'abnormal'
      : rawStatus === 'errored'
        ? 'errored'
        : 'ok'
  const attrs = raw?.attrs && typeof raw.attrs === 'object' ? raw.attrs as Record<string, unknown> : {}
  const started = new Date(raw?.started || now)
  const startedAt = Number.isNaN(started.getTime()) ? now.toISOString() : started.toISOString()
  return {
    id,
    release: String(attrs.release || raw?.release || '').trim().slice(0, 128),
    environment: String(attrs.environment || raw?.environment || 'production').trim().slice(0, 64) || 'production',
    platform: raw?.platform ? String(raw.platform).trim().slice(0, 16) : null,
    status,
    errors: Math.max(0, Math.min(1_000_000, Math.floor(Number(raw?.errors ?? 0)) || 0)),
    startedAt,
    userId: raw?.did != null ? String(raw.did).slice(0, 128) : null,
  }
}
