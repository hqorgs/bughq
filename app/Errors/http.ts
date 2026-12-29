/**
 * bughq — error ingest + issue API.
 *
 * The browser/server SDK (served at `/sdk.js`) POSTs captured errors to
 * `/errors`. Each event is fingerprinted and rolled up into an Issue (the
 * triage unit). The dashboard reads issues from `GET /api/projects/{id}/issues`.
 * Storage is Postgres, queried through bun-query-builder's `db`.
 */

import { currentUser, projectReadAccess, projectTriageAccess } from '../Support/access'
import { PROJECT_SCOPES, projectForToken } from '../Support/project-tokens'
import { db } from '@stacksjs/database'
import { sameOrigin } from '../Support/origin'
import { USAGE_HEADER } from '@stacksjs/hq/meter'
import { admitError, usageCounter } from '../Billing/meter'
import { isPro } from '../Billing/pro'
import { clientIp } from '../Support/client-ip'
import { dispatchAlerts } from '../Errors/alerts'
import { evaluateAndDispatchAlertRules } from '../Errors/alert-rules'
import { categorize, culprit, fingerprint, fingerprintFromParts, issueTitle, randomId } from '../Errors/fingerprint'
import { applyServerPiiRules, checkSpikeProtection, evaluateFingerprintRules, evaluateInboundFilter, parseProjectIngestRules } from '../Errors/inbound-filters'
import { authorizeIngest, identifyReporter, reportQuotaKey } from '../Errors/ingest'
import { allowAlert, rateLimit } from '../Errors/limits'
import { isDesktopPlatform, isNativePlatform, nativeCulprit, nativeFingerprintParts, parseNativeException, renderNativeStack } from '../Errors/native'
import { buildMetadata, clip, col255, headerIngestKey, MAX_MESSAGE, MAX_STACK, parseBatchEnvelope, parseIngestEnvelope } from '../Errors/payload'
import { buildDesktopSdkScript } from '../Errors/desktop-sdk'
import { scrubDesktopText, scrubValue } from '../Errors/scrub'
import { recordCronCheckin } from '../Monitors/monitors'
import { normalizeTransaction, recordTransaction } from '../Performance/tracing'
import { recordEventAttachment, recordReplaySegment, recordUserFeedback } from '../Replay/replay'
import { sessionFromEvent } from '../Releases/health'
import { parseSessions, recordSessions } from '../Releases/sessions'
import { symbolicate, symbolicateJs } from '../Symbols/store'
import { extractSentryKey, normalizeSentryEvent, normalizeSentrySession, parseSentryEnvelope } from '../Errors/sentry-envelope'
import { alertsMuted, bulkIssueIds, isIssueStatus, MAX_BULK_TRIAGE, snoozedUntil } from '../Errors/triage'
import { recordIssueActivity, resolveAutoAssignee, shouldReopenForRelease } from '../Errors/workflow'
import { appUrl, ingestUrl } from '../Support/urls'
import {
  buildAiCliCommand,
  buildAiFixPrompt,
  parseStackTrace,
  topAppFrame,
} from '../../resources/functions/bughq-issues'
import { matchesIssueSearchQuery } from '../../resources/functions/bughq-search'
import { issueTagFilterSql, parseIssueTagFilter } from '../Errors/tag-filter'

// Ingest abuse bounds. The public key gate is not enough on its own - a script
// with the key (readable from any bundle) could flood the ingest.
const MAX_BODY_BYTES = 256 * 1024 // reject payloads larger than this outright
// Fixed-window quotas (per process): per project, and per client IP across
// projects. Generous enough for a real error storm's client-deduped traffic,
// tight enough to kill a Postman flood.
const PROJECT_LIMIT = 120
const IP_LIMIT = 300
const RATE_WINDOW_MS = 10_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-BugHQ-Key, X-Sentry-Auth, Content-Encoding, Authorization',
  'Access-Control-Max-Age': '86400',
  // Without this a browser SDK cannot read the header the ingest answers with.
  'Access-Control-Expose-Headers': USAGE_HEADER,
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extraHeaders } })
}

// Resolve the current user from a bearer token (external API-token callers) or
// the HttpOnly `auth-token` session cookie (the dashboard's triage fetches now
// send credentials:'same-origin' with no bearer, and the plain HTML resolve
// form POST carries only the cookie). Used to owner-scope the issue endpoints
// so no tenant can read/mutate another tenant's issues.
async function userFromRequest(request: any): Promise<any | null> {
  // A full session only: an API token acts through the triage endpoints below.
  return currentUser(request)
}

/** The user's email, lowercased, for case-insensitive membership matching. */
function userEmail(user: any): string {
  return String(user?.email ?? '').trim().toLowerCase()
}

// CSRF belt-and-suspenders for the cookie-authenticated, CSRF-exempt issue
// endpoints. These accept a `token` cookie and are `.skipCsrf()`, so SameSite
// (Lax) is the only thing stopping a cross-site POST today. When the browser
// sends an Origin, require it to match this host; a forged cross-site request
// carries the attacker's Origin and is rejected. Absent Origin (non-browser
// callers, some same-origin form posts) falls through to the cookie+SameSite
// gate, and bearer-token API calls are same-origin anyway.
/**
 * True when `user` can access the issue: they own the project it belongs to, or
 * they're an invited member of it. Viewing and triage (resolve/ignore) are open
 * to members; only administrative actions are owner-only (see routes/projects).
 */
async function ownsIssue(user: any, issueId: string): Promise<boolean> {
  const row = (await db.unsafe(
    `SELECT 1 FROM issues i JOIN projects p ON p.id = i.project_id
     WHERE i.id = $1 AND (
       p.owner_id = $2
       OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND lower(m.email) = $3)
     ) LIMIT 1`,
    [issueId, Number(user.id), userEmail(user)],
  ))?.[0]
  return !!row
}

/** True when `user` can access the project (owner or invited member). */
async function ownsProject(user: any, projectId: string): Promise<boolean> {
  const row = (await db.unsafe(
    `SELECT 1 FROM projects p
     WHERE p.id = $1 AND (
       p.owner_id = $2
       OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND lower(m.email) = $3)
     ) LIMIT 1`,
    [projectId, Number(user.id), userEmail(user)],
  ))?.[0]
  return !!row
}

// ---------------------------------------------------------------------------
// Ingest
// ---------------------------------------------------------------------------


async function lookupIngestProject(requestedProject: string | null, providedKey: string | null) {
  if (requestedProject) {
    return (await db.unsafe(
      'SELECT id, ingest_key, is_active, owner_id, console_muted, ingest_rules FROM projects WHERE id = $1 LIMIT 1',
      [String(requestedProject)],
    ))?.[0] ?? null
  }
  if (providedKey) {
    return (await db.unsafe(
      'SELECT id, ingest_key, is_active, owner_id, console_muted, ingest_rules FROM projects WHERE ingest_key = $1 LIMIT 1',
      [String(providedKey)],
    ))?.[0] ?? null
  }
  return null
}

/** A report's project, by its ingest key or a browser key (app/Errors/ingest.ts). */
function reporterOf(requestedProject: string | null, providedKey: string | null) {
  return identifyReporter<Record<string, any> & { id: string, ingest_key: string | null, is_active: boolean | null }>(requestedProject, providedKey, {
    byId: id => lookupIngestProject(id, null),
    byKey: key => lookupIngestProject(null, key),
    byBrowserKey: async key => (await projectForToken(key, PROJECT_SCOPES.report))?.projectId ?? null,
  })
}

interface BatchMeta {
  issue?: string
  sampled?: boolean
  usageHeader?: string
}

async function storeIngestEvent(
  project: Record<string, any>,
  projectId: string,
  ownerPro: boolean,
  body: Record<string, any>,
  parsedValue: { errorType: string, message: string, stack?: string, fingerprintParts: string[] | null },
  request: any,
  batchOut?: BatchMeta,
): Promise<Response> {
  const now = new Date().toISOString()

  // Server-side off switch for console-derived issues.
  if (project.console_muted === true && parsedValue.errorType === 'ConsoleError')
    return json({ ok: true, muted: true })

  // Inbound filters, dynamic sampling, and spike protection run BEFORE quota metering.
  const ingestRules = parseProjectIngestRules(project.ingest_rules)
  const filterDecision = evaluateInboundFilter(ingestRules, {
    errorType: parsedValue.errorType,
    message: parsedValue.message,
    stack: parsedValue.stack,
    url: body.url ?? null,
    userAgent: request.headers?.get?.('user-agent') ?? null,
    release: body.release ?? null,
    environment: body.environment ?? 'production',
    level: body.level ?? 'error',
  })
  if (!filterDecision.allowed) {
    if (batchOut) {
      batchOut.sampled = true
      return new Response(null, { status: 200 })
    }
    return json({ ok: true, filtered: true, reason: filterDecision.reason }, 200)
  }
  if (!checkSpikeProtection(projectId, ingestRules.spikeMaxPerMinute)) {
    if (batchOut) {
      batchOut.sampled = true
      return new Response(null, { status: 200 })
    }
    return json({ ok: true, filtered: true, reason: 'spike_protection' }, 200)
  }

  // Meter this event against the owning account, and decide whether to keep it.
  const ownerId = project?.owner_id == null ? null : Number(project.owner_id)
  const quota = admitError(usageCounter, ownerId, ownerPro)
  if (batchOut && quota.headers[USAGE_HEADER])
    batchOut.usageHeader = quota.headers[USAGE_HEADER]
  if (batchOut && !quota.accept) {
    batchOut.sampled = true
    return new Response(null, { status: 200 })
  }
  if (!quota.accept)
    return json({ ok: true, sampled: true }, 200, quota.headers)

  const { fingerprintParts: fpOverride } = parsedValue
  let { errorType, message, stack } = parsedValue

  const platform = isNativePlatform(body.platform) ? body.platform : null
  const rawException = platform ? parseNativeException(body.exception) : null
  let nativeParts: string[] | null = null
  let nativeWhere: string | null = null
  let stored: Record<string, any> = body

  // Desktop events frequently carry local user paths (`/Users/<name>/...`).
  // Normalize them on ingest as well as in the SDK so usernames never land in
  // stored issues and identical bugs across different machines share one issue.
  if (isDesktopPlatform(platform)) {
    message = clip(scrubDesktopText(message), MAX_MESSAGE)
    if (stack)
      stack = clip(scrubDesktopText(stack), MAX_STACK)
    stored = {
      ...body,
      ...(body.extra && typeof body.extra === 'object' ? { extra: scrubValue(body.extra) } : {}),
      ...(Array.isArray(body.breadcrumbs) ? { breadcrumbs: scrubValue(body.breadcrumbs) } : {}),
      ...(body.report && typeof body.report === 'object' ? { report: scrubValue(body.report) } : {}),
    }
  }

  // Apply project-configured server-side PII scrubbing rules across message, stack, user, and metadata
  message = clip(applyServerPiiRules(message, ingestRules.piiRules), MAX_MESSAGE)
  if (stack)
    stack = clip(applyServerPiiRules(stack, ingestRules.piiRules), MAX_STACK)
  if (stored.extra && typeof stored.extra === 'object')
    stored = { ...stored, extra: applyServerPiiRules(stored.extra, ingestRules.piiRules) }
  if (Array.isArray(stored.breadcrumbs))
    stored = { ...stored, breadcrumbs: applyServerPiiRules(stored.breadcrumbs, ingestRules.piiRules) }
  if (stored.user && typeof stored.user === 'object')
    stored = { ...stored, user: applyServerPiiRules(stored.user, ingestRules.piiRules) }
  const scrubbedUser = stored.user && typeof stored.user === 'object' ? stored.user : body.user

  if (platform && rawException) {
    const sym = await symbolicate(projectId, platform, typeof body.release === 'string' ? body.release : null, rawException, {
      appPackage: typeof body.contexts?.app?.id === 'string' ? body.contexts.app.id : undefined,
      type: errorType,
      message,
    })
    errorType = clip(sym.type ?? errorType, 255)
    message = clip(isDesktopPlatform(platform) ? scrubDesktopText(sym.message ?? message) : (sym.message ?? message), MAX_MESSAGE)
    stack = clip(renderNativeStack(platform, errorType, message, sym.exception), MAX_STACK)
    nativeParts = nativeFingerprintParts(platform, errorType, sym.exception)
    nativeWhere = nativeCulprit(platform, sym.exception)
    stored = {
      ...stored,
      exception: sym.exception,
      symbolication: { symbolicated: sym.symbolicated, missing: sym.missing },
    }
  }
  else if (stack) {
    const js = await symbolicateJs(projectId, typeof body.release === 'string' ? body.release : null, stack, {
      expectMaps: isDesktopPlatform(platform),
    })
    if (js.symbolicated || js.missing.length) {
      stack = clip(isDesktopPlatform(platform) ? scrubDesktopText(js.stack) : js.stack, MAX_STACK)
      stored = { ...stored, symbolication: { symbolicated: js.symbolicated, missing: js.missing } }
    }
  }

  const where = nativeWhere ?? culprit(stack)
  const ruleFp = evaluateFingerprintRules(ingestRules, {
    errorType,
    message,
    stack,
    url: body.url ?? null,
    release: body.release ?? null,
    environment: body.environment ?? 'production',
    level: body.level ?? 'error',
    culprit: where,
  })
  const fp = fpOverride
    ? fingerprintFromParts(fpOverride)
    : ruleFp
      ? fingerprintFromParts(ruleFp)
      : nativeParts
        ? fingerprintFromParts(nativeParts)
        : fingerprint(errorType, message, stack)

  const title = issueTitle(errorType, message)
  const existingIssue = (await db.unsafe(
    'SELECT id, status, resolved_in_release, assignee_email, merged_into_issue_id, snoozed_until FROM issues WHERE project_id = $1 AND fingerprint = $2 LIMIT 1',
    [String(projectId), fp],
  ))?.[0] ?? null
  const eventRelease = typeof body.release === 'string' && body.release.trim() ? body.release.trim() : null
  const canReopen = existingIssue?.status === 'resolved'
    ? shouldReopenForRelease(existingIssue.resolved_in_release, eventRelease)
    : true
  const autoAssignee = !existingIssue?.assignee_email
    ? await resolveAutoAssignee(String(projectId), {
        culprit: where,
        stack,
        url: body.url ?? null,
        errorType,
        tags: stored.tags && typeof stored.tags === 'object' ? stored.tags : null,
      })
    : null

  const rolled = (await db.unsafe(
    `WITH prev AS (
       SELECT status AS prev_status FROM issues
        WHERE project_id = $2 AND fingerprint = $3
     ), up AS (
       INSERT INTO issues (
         id, project_id, fingerprint, title, culprit, error_type, level,
         status, count, users_affected, first_seen, last_seen, assignee_email, substatus
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'unresolved', 1, 0, $8, $8, $9, 'new')
       ON CONFLICT (project_id, fingerprint) DO UPDATE SET
         count      = COALESCE(issues.count, 0) + 1,
         last_seen  = GREATEST(issues.last_seen, EXCLUDED.last_seen),
         first_seen = COALESCE(issues.first_seen, EXCLUDED.first_seen),
         assignee_email = COALESCE(issues.assignee_email, EXCLUDED.assignee_email),
         status     = CASE
                        WHEN issues.status IS NULL THEN 'unresolved'
                        WHEN issues.status = 'resolved' AND $10 = FALSE THEN 'resolved'
                        WHEN issues.status = 'resolved' THEN 'unresolved'
                        ELSE issues.status
                      END,
         substatus  = CASE
                        WHEN issues.status = 'resolved' AND $10 = TRUE THEN 'regressed'
                        ELSE issues.substatus
                      END
       RETURNING id, count, (xmax = 0) AS inserted
     )
     SELECT up.id, up.count, up.inserted, (SELECT prev_status FROM prev) AS prev_status
       FROM up`,
    [randomId(), String(projectId), fp, title, col255(where), col255(errorType), col255(body.level ?? 'error'), now, autoAssignee, canReopen],
  ))?.[0]

  if (!rolled?.id)
    return json({ error: 'could not record issue' }, 500)

  const issueId = String(existingIssue?.merged_into_issue_id || rolled.id)
  const isNewIssue = rolled.inserted === true
  const isRegression = !isNewIssue && canReopen && String(rolled.prev_status ?? '') === 'resolved'
  if (isRegression) {
    void recordIssueActivity({
      issueId,
      projectId: String(projectId),
      type: 'regressed',
      data: { release: eventRelease },
    })
  }
  else if (isNewIssue && autoAssignee) {
    void recordIssueActivity({
      issueId,
      projectId: String(projectId),
      type: 'auto_assigned',
      data: { assignee_email: autoAssignee },
    })
  }

  if ((isNewIssue || isRegression) && await allowAlert(String(projectId))) {
    const kind = isNewIssue ? 'new' : 'regression'
    dispatchAlerts(String(projectId), {
      id: issueId,
      title,
      culprit: where,
      level: body.level ?? 'error',
      environment: body.environment ?? null,
      count: Number(rolled.count ?? 1),
    }, kind).catch(err => console.error(`[alerts] ${kind} alert failed:`, err instanceof Error ? err.message : err))
  }

  // Evaluate project-configured threshold, user-impact, and routed alert rules
  const evalBase = {
    issueId,
    title,
    culprit: where,
    level: body.level ?? 'error',
    environment: body.environment ?? 'production',
    tags: stored.tags && typeof stored.tags === 'object' ? stored.tags : null,
  }
  if (isNewIssue || isRegression) {
    evaluateAndDispatchAlertRules(String(projectId), {
      ...evalBase,
      trigger: isNewIssue ? 'new_issue' : 'regression',
    }).catch(() => {})
  }
  // Ignoring or snoozing an issue promises quiet: threshold rules skip it until
  // the snooze runs out or someone reopens it.
  if (!alertsMuted(existingIssue)) {
    evaluateAndDispatchAlertRules(String(projectId), {
      ...evalBase,
      trigger: 'event_threshold',
    }).catch(() => {})
  }

  await db.insertInto('error_events').values({
    id: randomId(),
    project_id: String(projectId),
    issue_id: issueId,
    message,
    stack: stack ?? null,
    error_type: col255(errorType),
    category: col255(categorize(errorType, message)),
    severity: col255(body.level ?? 'error'),
    fingerprint: fp,
    url: body.url ?? null,
    browser: col255(body.browser),
    os: col255(body.os),
    user_agent: request.headers?.get('user-agent') ?? null,
    framework: col255(body.framework),
    release: col255(body.release),
    environment: col255(body.environment ?? 'production'),
    user_context: scrubbedUser ? JSON.stringify(scrubbedUser) : null,
    metadata: buildMetadata(stored),
    timestamp: now,
  }).execute()

  const sessionUpdate = sessionFromEvent(body, platform, rawException, now)
  if (sessionUpdate)
    await recordSessions(projectId, [sessionUpdate]).catch(err => console.error('[sessions] could not mark session:', err instanceof Error ? err.message : err))

  if (batchOut) {
    batchOut.issue = issueId
    return new Response(null, { status: 201 })
  }
  return json({ ok: true, issue: issueId }, 201, quota.headers)
}

async function errorIngest(request: any): Promise<Response> {
  const declaredLen = Number(request.headers?.get('content-length') || 0)
  if (declaredLen > MAX_BODY_BYTES)
    return json({ error: 'payload too large' }, 413)

  const body = request.jsonBody ?? {}
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES)
    return json({ error: 'payload too large' }, 413)
  const parsed = parseIngestEnvelope(body, headerIngestKey(request.headers))
  if (!parsed.ok)
    return json({ error: parsed.error }, 400)

  const ip = clientIp(request)
  const ipLimit = await rateLimit(`ip:${ip}`, IP_LIMIT, RATE_WINDOW_MS)
  if (!ipLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(ipLimit.retryAfter) })

  const { providedKey, requestedProject } = parsed.value
  const reporter = await reporterOf(requestedProject, providedKey)
  if (!reporter.ok)
    return json({ error: reporter.error }, reporter.status)

  const { project } = reporter
  const projectId = String(project.id)
  const projLimit = await rateLimit(reportQuotaKey(projectId, reporter.credential), PROJECT_LIMIT, RATE_WINDOW_MS)
  if (!projLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(projLimit.retryAfter) })

  const ownerId = project?.owner_id == null ? null : Number(project.owner_id)
  const ownerPro = await isPro(ownerId)
  return storeIngestEvent(project, projectId, ownerPro, body, parsed.value, request)
}


/**
 * `POST /api/errors/batch`: replay an offline desktop/mobile outbox in one
 * HTTP round-trip (up to 25 events). Shares the exact same auth, rate-limit,
 * metering, scrubbing, and issue-rollup pipeline as `POST /api/errors`.
 */
async function errorBatchIngest(request: any): Promise<Response> {
  const maxBatchBytes = MAX_BODY_BYTES * 2
  const declaredLen = Number(request.headers?.get('content-length') || 0)
  if (declaredLen > maxBatchBytes)
    return json({ error: 'payload too large' }, 413)

  const body = request.jsonBody ?? {}
  if (Buffer.byteLength(JSON.stringify(body)) > maxBatchBytes)
    return json({ error: 'payload too large' }, 413)
  const parsed = parseBatchEnvelope(body, headerIngestKey(request.headers))
  if (!parsed.ok)
    return json({ error: parsed.error }, 400)

  const ip = clientIp(request)
  const ipLimit = await rateLimit(`ip:${ip}`, IP_LIMIT, RATE_WINDOW_MS)
  if (!ipLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(ipLimit.retryAfter) })

  const { providedKey, requestedProject, events } = parsed.value
  const reporter = await reporterOf(requestedProject, providedKey)
  if (!reporter.ok)
    return json({ error: reporter.error }, reporter.status)

  const { project } = reporter
  const projectId = String(project.id)
  const projLimit = await rateLimit(reportQuotaKey(projectId, reporter.credential), PROJECT_LIMIT, RATE_WINDOW_MS)
  if (!projLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(projLimit.retryAfter) })

  const ownerId = project?.owner_id == null ? null : Number(project.owner_id)
  const ownerPro = await isPro(ownerId)
  const issues: string[] = []
  let accepted = 0
  let sampled = 0
  let lastUsageHeader: string | null = null

  for (const item of events) {
    const meta: BatchMeta = {}
    await storeIngestEvent(project, projectId, ownerPro, item.body, item.envelope, request, meta)
    if (meta.usageHeader)
      lastUsageHeader = meta.usageHeader
    if (meta.issue) {
      accepted++
      issues.push(meta.issue)
    }
    else if (meta.sampled) {
      sampled++
    }
  }

  return json({ ok: true, accepted, sampled, issues }, 202, lastUsageHeader ? { [USAGE_HEADER]: lastUsageHeader } : {})
}


async function readRawIngestBytes(request: any, maxBytes: number): Promise<Uint8Array | null> {
  let rawBytes: Uint8Array
  if (typeof request.arrayBuffer === 'function') {
    rawBytes = new Uint8Array(await request.arrayBuffer())
  }
  else if (typeof request.text === 'function') {
    rawBytes = new TextEncoder().encode(await request.text())
  }
  else if (typeof request.body === 'string') {
    rawBytes = new TextEncoder().encode(request.body)
  }
  else if (request.jsonBody != null) {
    rawBytes = new TextEncoder().encode(JSON.stringify(request.jsonBody))
  }
  else {
    return new Uint8Array(0)
  }
  if (rawBytes.byteLength > maxBytes)
    return null
  const enc = String(request.headers?.get?.('content-encoding') ?? '').toLowerCase()
  if (enc.includes('gzip') && rawBytes.byteLength > 0) {
    try {
      const gunzipped = Bun.gunzipSync(rawBytes)
      if (gunzipped.byteLength > maxBytes * 4)
        return null
      return gunzipped
    }
    catch {
      return null
    }
  }
  return rawBytes
}

/**
 * Drop-in Sentry Store API (`POST /api/{projectId}/store/`).
 * Accepts legacy & modern Sentry JSON event payloads using `X-Sentry-Auth`,
 * `?sentry_key=...`, or Basic auth.
 */
async function sentryStoreIngest(request: any): Promise<Response> {
  const projectParam = String(request.params?.projectId ?? '').trim() || null
  const rawBytes = await readRawIngestBytes(request, MAX_BODY_BYTES)
  if (!rawBytes)
    return json({ error: 'payload too large' }, 413)

  let rawEvent: Record<string, any> | null = null
  if (rawBytes.byteLength > 0) {
    try {
      rawEvent = JSON.parse(new TextDecoder().decode(rawBytes))
    }
    catch {
      return json({ error: 'invalid json' }, 400)
    }
  }
  else if (request.jsonBody && typeof request.jsonBody === 'object') {
    rawEvent = request.jsonBody
  }
  if (!rawEvent || typeof rawEvent !== 'object')
    return json({ error: 'invalid event payload' }, 400)

  const ip = clientIp(request)
  const ipLimit = await rateLimit(`ip:${ip}`, IP_LIMIT, RATE_WINDOW_MS)
  if (!ipLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(ipLimit.retryAfter) })

  const providedKey = extractSentryKey({ headers: request.headers, url: String(request.url ?? '') })
  const project = await lookupIngestProject(projectParam, providedKey)
  const auth = authorizeIngest(project, providedKey)
  if (!auth.ok)
    return json({ error: auth.error }, auth.status)

  const projectId = String(project.id)
  const projLimit = await rateLimit(`proj:${projectId}`, PROJECT_LIMIT, RATE_WINDOW_MS)
  if (!projLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(projLimit.retryAfter) })

  const ownerId = project?.owner_id == null ? null : Number(project.owner_id)
  const ownerPro = await isPro(ownerId)
  const normalized = normalizeSentryEvent(rawEvent)
  const meta: BatchMeta = {}
  await storeIngestEvent(project, projectId, ownerPro, normalized.body, normalized.parsed, request, meta)
  return json(
    { id: normalized.eventId, ...(meta.issue ? { issue: meta.issue } : {}), ...(meta.sampled ? { sampled: true } : {}) },
    200,
    meta.usageHeader ? { [USAGE_HEADER]: meta.usageHeader } : {},
  )
}

/**
 * Drop-in Sentry Envelope API (`POST /api/{projectId}/envelope/`).
 * Accepts multi-item NDJSON envelopes (`event`, `session`, `transaction`,
 * `check_in`, `attachment`, `user_report`, `feedback`, `replay_event`,
 * `replay_recording`) from any official Sentry SDK.
 */
async function sentryEnvelopeIngest(request: any): Promise<Response> {
  const projectParam = String(request.params?.projectId ?? '').trim() || null
  const rawBytes = await readRawIngestBytes(request, MAX_BODY_BYTES * 4)
  if (!rawBytes)
    return json({ error: 'payload too large' }, 413)

  const envelope = parseSentryEnvelope(rawBytes)
  if (!envelope)
    return json({ error: 'invalid sentry envelope' }, 400)

  const ip = clientIp(request)
  const ipLimit = await rateLimit(`ip:${ip}`, IP_LIMIT, RATE_WINDOW_MS)
  if (!ipLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(ipLimit.retryAfter) })

  const providedKey = extractSentryKey({
    headers: request.headers,
    url: String(request.url ?? ''),
    dsn: typeof envelope.header.dsn === 'string' ? envelope.header.dsn : null,
  })
  const project = await lookupIngestProject(projectParam, providedKey)
  const auth = authorizeIngest(project, providedKey)
  if (!auth.ok)
    return json({ error: auth.error }, auth.status)

  const projectId = String(project.id)
  const projLimit = await rateLimit(`proj:${projectId}`, PROJECT_LIMIT * 2, RATE_WINDOW_MS)
  if (!projLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(projLimit.retryAfter) })

  const ownerId = project?.owner_id == null ? null : Number(project.owner_id)
  const ownerPro = await isPro(ownerId)
  const sessions = []
  let lastEventId = String(envelope.header.event_id ?? '')
  let lastUsageHeader: string | null = null
  let accepted = 0

  for (const item of envelope.items) {
    const kind = String(item.header.type || '').toLowerCase()
    if (kind === 'event' && item.json) {
      const normalized = normalizeSentryEvent(item.json, envelope.header)
      lastEventId = normalized.eventId
      const meta: BatchMeta = {}
      await storeIngestEvent(project, projectId, ownerPro, normalized.body, normalized.parsed, request, meta)
      if (meta.usageHeader)
        lastUsageHeader = meta.usageHeader
      if (meta.issue)
        accepted++
    }
    else if (kind === 'session' && item.json) {
      const sess = normalizeSentrySession(item.json)
      if (sess)
        sessions.push(sess)
    }
    else if (kind === 'transaction' && item.json) {
      const tx = normalizeTransaction(item.json)
      if (tx) {
        await recordTransaction(projectId, tx).catch(err => console.error('[sentry-envelope] transaction failed:', err instanceof Error ? err.message : err))
        accepted++
      }
    }
    else if (kind === 'check_in' && item.json) {
      const slug = String(item.json.monitor_slug ?? '').trim()
      if (slug) {
        const st = String(item.json.status ?? 'ok').toLowerCase()
        await recordCronCheckin(projectId, slug, {
          status: st === 'in_progress' ? 'in_progress' : (st === 'error' ? 'error' : 'ok'),
          durationMs: item.json.duration != null ? Number(item.json.duration) * 1000 : null,
          environment: item.json.environment,
          schedule: item.json.monitor_config?.schedule?.value,
          timezone: item.json.monitor_config?.timezone,
          payload: item.json,
        }).catch(err => console.error('[sentry-envelope] check_in failed:', err instanceof Error ? err.message : err))
        accepted++
      }
    }
    else if ((kind === 'user_report' || kind === 'feedback') && item.json) {
      const fb = item.json.contexts?.feedback ?? item.json
      if (fb?.message || fb?.comments) {
        await recordUserFeedback(projectId, {
          event_id: item.json.event_id ?? lastEventId,
          name: fb.name,
          email: fb.contact_email ?? fb.email,
          message: fb.message ?? fb.comments,
          url: fb.url,
        }).catch(() => {})
        accepted++
      }
    }
    else if (kind === 'attachment' && item.payload.byteLength > 0) {
      await recordEventAttachment({
        projectId,
        eventId: lastEventId || randomId(),
        filename: String(item.header.filename || 'attachment.bin'),
        contentType: item.header.content_type ? String(item.header.content_type) : undefined,
        bytes: item.payload,
      }).catch(() => {})
      accepted++
    }
    else if ((kind === 'replay_event' || kind === 'replay_recording') && item.json) {
      await recordReplaySegment(projectId, item.json).catch(() => {})
      accepted++
    }
  }

  if (sessions.length > 0)
    await recordSessions(projectId, sessions).catch(err => console.error('[sentry-envelope] sessions failed:', err instanceof Error ? err.message : err))

  return json(
    { id: lastEventId || randomId(), accepted },
    200,
    lastUsageHeader ? { [USAGE_HEADER]: lastUsageHeader } : {},
  )
}

// ---------------------------------------------------------------------------
// Session ingest (release health)
// ---------------------------------------------------------------------------

/**
 * `POST /sessions`: one row per app launch from the mobile and desktop SDKs, the
 * denominator for crash-free sessions. Authenticated by the ingest key exactly
 * like `/errors`, and accepts a batch so a device coming back online replays its
 * whole queue in one request.
 *
 * Not metered against the plan: a session is not an event, and charging for
 * the denominator would make measuring crashes cost more than having them.
 */
async function sessionIngest(request: any): Promise<Response> {
  const declaredLen = Number(request.headers?.get('content-length') || 0)
  if (declaredLen > 64 * 1024)
    return json({ error: 'payload too large' }, 413)
  const body = request.jsonBody ?? {}
  if (Buffer.byteLength(JSON.stringify(body)) > 64 * 1024)
    return json({ error: 'payload too large' }, 413)
  const key = request.headers?.get('x-bughq-key') || body.key
  if (!key)
    return json({ error: 'invalid ingest key' }, 401)

  const ip = clientIp(request)
  const ipLimit = await rateLimit(`sess-ip:${ip}`, IP_LIMIT, RATE_WINDOW_MS)
  if (!ipLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(ipLimit.retryAfter) })

  const project = ((await db.unsafe(
    'SELECT id, ingest_key, is_active FROM projects WHERE ingest_key = $1 LIMIT 1',
    [String(key)],
  ))?.[0] ?? null) as { id: string, ingest_key: string | null, is_active: boolean | null } | null
  const auth = authorizeIngest(project, String(key))
  if (!auth.ok || !project)
    return json({ error: auth.ok ? 'unknown project' : auth.error }, auth.ok ? 404 : auth.status)
  const projectId = String(project.id)

  const projLimit = await rateLimit(`sess-proj:${projectId}`, PROJECT_LIMIT * 4, RATE_WINDOW_MS)
  if (!projLimit.ok)
    return json({ error: 'rate limited' }, 429, { 'Retry-After': String(projLimit.retryAfter) })

  const sessions = parseSessions(body)
  if (sessions.length)
    await recordSessions(projectId, sessions)
  return json({ ok: true, accepted: sessions.length }, 202)
}


// ---------------------------------------------------------------------------
// Issues API (dashboard)
// ---------------------------------------------------------------------------

async function listProjectIssues(request: any): Promise<Response> {
  const projectId = request.params.projectId
  // A person who can see the project, or a read key issued for it (#19).
  const access = await projectReadAccess(request, projectId)
  if (!access.ok)
    return json({ error: access.error }, access.status)
  const status = request.query?.status
  const rawQuery = String(request.query?.q ?? request.query?.query ?? '').trim()
  const sparkWindow = String(request.query?.sparkline ?? '24h').toLowerCase() === '14d' ? '14d' : '24h'
  const cols = 'id, title, culprit, error_type, level, status, count, first_seen, last_seen, snoozed_until, assignee_email, priority, resolved_in_release, substatus'
  const where = ['project_id = $1', 'merged_into_issue_id IS NULL']
  const params: unknown[] = [projectId]
  if (status === 'snoozed') {
    where.push('snoozed_until IS NOT NULL', 'snoozed_until > NOW()')
  }
  else if (status === 'unresolved') {
    where.push(`status = 'unresolved'`, '(snoozed_until IS NULL OR snoozed_until <= NOW())')
  }
  else if (status) {
    params.push(status)
    where.push(`status = $${params.length}`)
  }
  // Only the issues with an event carrying this tag, counted over those events (#61)
  const tagFilter = parseIssueTagFilter(request.query)
  const tagged = tagFilter ? issueTagFilterSql(tagFilter, params.length + 1) : null
  if (tagged)
    params.push(...tagged.params)
  const orderBy = tagged ? 'tagged.tag_last_seen' : 'last_seen'
  const issues: any[] | null = await db.unsafe(
    `SELECT ${cols}${tagged?.columns ?? ''} FROM issues ${tagged?.join ?? ''} WHERE ${where.join(' AND ')} ORDER BY ${orderBy} DESC LIMIT 100`,
    params,
  )

  let rows = issues ?? []
  if (rawQuery) {
    const user = await currentUser(request).catch(() => null)
    rows = rows.filter(row => matchesIssueSearchQuery(row, rawQuery, { currentUserEmail: user?.email }))
  }

  // Attach 24h (hourly) or 14d (daily) sparkline buckets in a single aggregate query
  if (rows.length > 0) {
    const ids = rows.map(r => String(r.id))
    const bucketCount = sparkWindow === '14d' ? 14 : 24
    const bucketSec = sparkWindow === '14d' ? 86400 : 3600
    const intervalSql = sparkWindow === '14d' ? '14 days' : '24 hours'
    try {
      const sparkRows = await db.unsafe(
        `SELECT issue_id,
                FLOOR(EXTRACT(EPOCH FROM (NOW() - timestamp)) / ${bucketSec})::int AS age_bucket,
                COUNT(*)::int AS cnt
           FROM error_events
          WHERE project_id = $1
            AND issue_id = ANY($2)
            AND timestamp >= NOW() - INTERVAL '${intervalSql}'
          GROUP BY issue_id, age_bucket`,
        [projectId, ids],
      )
      const byIssue = new Map<string, number[]>()
      for (const sr of sparkRows ?? []) {
        const iid = String(sr.issue_id)
        const age = Number(sr.age_bucket)
        if (age < 0 || age >= bucketCount)
          continue
        let arr = byIssue.get(iid)
        if (!arr) {
          arr = Array.from({ length: bucketCount }, () => 0)
          byIssue.set(iid, arr)
        }
        arr[bucketCount - 1 - age] = Number(sr.cnt) || 0
      }
      rows = rows.map(row => ({
        ...row,
        sparkline: byIssue.get(String(row.id)) ?? Array.from({ length: bucketCount }, () => 0),
      }))
    }
    catch {
      // Non-fatal if timestamp aggregation fails
    }
  }

  return json({ issues: rows })
}

async function showIssue(request: any): Promise<Response> {
  const issueId = request.params.issueId
  // The issue is read before anyone is authorised, and returned only after.
  // Answering 404 for a missing id before checking the caller would tell an
  // unauthenticated one which issue ids exist, so: fetch, authorise against
  // the issue's project (an empty id when there is none, which no key and no
  // user can read), then answer.
  const issue = (await db.unsafe('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
  const access = await projectReadAccess(request, issue ? String(issue.project_id) : '')
  if (!access.ok)
    return json({ error: access.error }, access.status)
  if (!issue)
    return json({ error: 'not found' }, 404)
  const events = await db.unsafe(
    'SELECT * FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 25',
    [issueId],
  )
  return json({ issue, events: events ?? [] })
}

export function buildIssuePromptResponse(
  issue: Record<string, any>,
  latestEvent: Record<string, any> | null,
  options: { origin?: string, projectName?: string } = {},
) {
  const issueId = String(issue.id ?? '')
  const projectSlug = String(issue.project_id ?? '')
  const issueUrl = options.origin && issueId ? `${options.origin.replace(/\/+$/, '')}/issue/${encodeURIComponent(issueId)}` : ''
  const normIssue = {
    id: issueId,
    title: String(issue.title ?? 'Untitled error'),
    culprit: String(issue.culprit ?? ''),
    errorType: String(issue.error_type ?? 'Error'),
    level: String(issue.level ?? 'error'),
    status: String(issue.status ?? 'unresolved'),
    count: Number(issue.count ?? 1),
    firstSeen: issue.first_seen ? String(issue.first_seen) : null,
    lastSeen: issue.last_seen ? String(issue.last_seen) : null,
  }
  const normEvent = latestEvent
    ? {
        id: String(latestEvent.id ?? ''),
        timestamp: String(latestEvent.timestamp ?? ''),
        environment: String(latestEvent.environment ?? 'production'),
        release: String(latestEvent.release ?? ''),
        stackTrace: String(latestEvent.stack ?? ''),
        message: String(latestEvent.message ?? ''),
        url: latestEvent.url ? String(latestEvent.url) : undefined,
        browser: latestEvent.browser ? String(latestEvent.browser) : undefined,
        os: latestEvent.os ? String(latestEvent.os) : undefined,
        framework: latestEvent.framework ? String(latestEvent.framework) : undefined,
        metadata: latestEvent.metadata,
        userContext: latestEvent.user_context,
      }
    : null
  const input = {
    issue: normIssue,
    event: normEvent,
    projectName: options.projectName || projectSlug,
    projectSlug,
    issueUrl,
  }
  const prompt = buildAiFixPrompt(input)
  const topFrame = topAppFrame(parseStackTrace(normEvent?.stackTrace || '', normIssue.errorType, normEvent?.message || normIssue.title))
  return {
    issue_id: issueId,
    project_id: projectSlug,
    issue_url: issueUrl,
    prompt,
    claude_command: buildAiCliCommand('claude', input),
    codex_command: buildAiCliCommand('codex', input),
    top_frame: topFrame
      ? { file: topFrame.file, func: topFrame.func, line: topFrame.line, col: topFrame.col, is_app: topFrame.isApp }
      : null,
  }
}

async function showIssuePrompt(request: any): Promise<Response> {
  const issueId = request.params.issueId
  const issue = (await db.unsafe('SELECT * FROM issues WHERE id = $1 LIMIT 1', [issueId]))?.[0]
  const access = await projectReadAccess(request, issue ? String(issue.project_id) : '')
  if (!access.ok)
    return json({ error: access.error }, access.status)
  if (!issue)
    return json({ error: 'not found' }, 404)

  const [latestRows, projectRows] = await Promise.all([
    db.unsafe('SELECT * FROM error_events WHERE issue_id = $1 ORDER BY timestamp DESC LIMIT 1', [issueId]),
    db.unsafe('SELECT name FROM projects WHERE id = $1 LIMIT 1', [String(issue.project_id)]),
  ])
  const latest = latestRows?.[0] ?? null
  const projectName = projectRows?.[0]?.name ? String(projectRows[0].name) : String(issue.project_id)

  // The proxy forwards the internal API URL. Link to the public dashboard instead.
  const origin = appUrl()
  let format = ''
  try {
    const parsed = new URL(String(request.url ?? 'https://bughq.org'))
    format = (parsed.searchParams.get('format') || '').toLowerCase()
  }
  catch {}

  const payload = buildIssuePromptResponse(issue, latest, { origin, projectName })
  const accept = String(request.headers?.get?.('accept') || '').toLowerCase()
  if (format === 'json' || (!format && accept.includes('application/json') && !accept.includes('text/plain') && !accept.includes('text/markdown'))) {
    return json(payload)
  }

  return new Response(`${payload.prompt}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

/**
 * The only statuses an issue may hold. Both the JSON endpoint and the form
 * endpoint validate against this, and the ingest's regression branch depends on
 * 'resolved' being spelled exactly this way.
 */
async function resolveIssue(request: any): Promise<Response> {
  if (!sameOrigin(request))
    return json({ error: 'forbidden' }, 403)
  const issueId = request.params.issueId
  const user = await userFromRequest(request)
  if (!user)
    return json({ error: 'unauthorized' }, 401)
  if (!(await ownsIssue(user, issueId)))
    return json({ error: 'not found' }, 404)
  // Validated against the same whitelist as the form endpoint below. This one
  // wrote request.jsonBody.status straight into the column: any string at all
  // became an issue's status, and since every filter tab queries `status = ...`
  // (dashboard.stx) a typo or a probe silently removed the issue from
  // Unresolved, Resolved AND the ingest's regression check, which only reopens
  // rows reading exactly 'resolved'. Unreachable from any tab, and no longer
  // able to alert.
  // Snooze branch. `{ snooze: '1h' }` hides the issue until then; `{ snooze:
  // null }` wakes it now. Snooze is a COLUMN, not a status — a snoozed issue is
  // still unresolved, so nothing has to remember what to restore it to, and
  // expiry is a WHERE predicate rather than a job that could die and hide an
  // issue forever.
  if ('snooze' in (request.jsonBody ?? {})) {
    const key = request.jsonBody.snooze
    if (key === null) {
      await db.unsafe('UPDATE issues SET snoozed_until = NULL WHERE id = $1', [issueId])
      return json({ ok: true, snoozed_until: null })
    }
    const until = snoozedUntil(key)
    if (!until)
      return json({ error: 'invalid snooze duration' }, 400)
    // Computed here rather than accepting a client timestamp: a caller could
    // otherwise snooze an issue until the year 3000 and remove it from every
    // tab permanently.
    // Snoozing implies the issue is open. Doing this in one statement keeps a
    // snoozed row from ever being simultaneously resolved or ignored, which is
    // what lets the Snoozed and Ignored tabs stay disjoint without a constraint.
    await db.unsafe(
      `UPDATE issues SET snoozed_until = $1, status = 'unresolved' WHERE id = $2`,
      [until, issueId],
    )
    return json({ ok: true, snoozed_until: until })
  }

  const status = request.jsonBody?.status ?? 'resolved'
  if (!isIssueStatus(status))
    return json({ error: 'invalid status' }, 400)
  // Any status change clears the snooze. Without this a resolved issue could
  // still carry a future snoozed_until and reappear on the Snoozed tab, which
  // is meant to hold open work only.
  await db.unsafe('UPDATE issues SET status = $1, snoozed_until = NULL WHERE id = $2', [status, issueId])
  return json({ ok: true, status })
}

// Form-friendly status change used by the issue detail page's Resolve/Ignore/
// Reopen buttons. Plain HTML form POST (no JS) -> 302 back to the issue, so the
// page reflects the new status on reload.
async function updateIssueStatusForm(request: any): Promise<Response> {
  if (!sameOrigin(request))
    return json({ error: 'forbidden' }, 403)
  const issueId = request.params.issueId
  const to = request.query?.to ?? request.jsonBody?.to ?? 'resolved'
  if (!isIssueStatus(to))
    return json({ error: 'invalid status' }, 400)
  const user = await userFromRequest(request)
  if (!user)
    return json({ error: 'unauthorized' }, 401)
  if (!(await ownsIssue(user, issueId)))
    return json({ error: 'not found' }, 404)
  await db.unsafe('UPDATE issues SET status = $1 WHERE id = $2', [to, issueId])
  return new Response(null, {
    status: 302,
    headers: { Location: `/issue/${encodeURIComponent(issueId)}`, ...CORS },
  })
}

// ---------------------------------------------------------------------------
// Triage API (machine-to-machine)
// ---------------------------------------------------------------------------

// Change the status of one issue, or of up to MAX_BULK_TRIAGE of them, in a
// project. For whatever closes issues without a person at the keyboard: a
// release pipeline resolving what it shipped a fix for, an agent that has
// verified one. Authorised by an API token carrying `issues:triage`
// (app/Support/access.ts), sent as `Authorization: Bearer`, or by a signed-in
// owner or member, who can already do this from the issue page.
//
// The project is in the path, the caller must be able to access it, and the
// statement below is scoped to it, so an id from another project is reported
// as missing: the same answer an id that does not exist gets.
//
// Resolving through here is the same act as pressing Resolve: the status is
// set and any snooze is cleared, and an issue that occurs again afterwards is
// reopened by the ingest as a regression.
async function changeIssueStatuses(request: any, projectId: string, ids: string[], status: unknown): Promise<{ response: Response, updated: string[] }> {
  if (!sameOrigin(request))
    return { response: json({ error: 'forbidden' }, 403), updated: [] }
  const access = await projectTriageAccess(request, projectId)
  if (!access.ok)
    return { response: json({ error: access.error }, access.status), updated: [] }
  if (!isIssueStatus(status))
    return { response: json({ error: 'invalid status' }, 400), updated: [] }

  const placeholders = ids.map((_, index) => `$${index + 3}`).join(', ')
  const rows = await db.unsafe(
    `UPDATE issues SET status = $1, snoozed_until = NULL
     WHERE project_id = $2 AND id IN (${placeholders})
     RETURNING id`,
    [status, projectId, ...ids],
  )
  const updated = (rows ?? []).map((row: any) => String(row.id))
  const missing = ids.filter(id => !updated.includes(id))
  return { response: json({ ok: true, status, updated, missing }), updated }
}

async function triageIssue(request: any): Promise<Response> {
  const issueId = String(request.params.issueId ?? '')
  const ids = bulkIssueIds([issueId])
  if (!ids)
    return json({ error: 'invalid issue id' }, 400)
  const projectId = String(request.params.projectId ?? '')

  if ('snooze' in (request.jsonBody ?? {})) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const access = await projectTriageAccess(request, projectId)
    if (!access.ok)
      return json({ error: access.error }, access.status)
    const key = request.jsonBody.snooze
    if (key === null) {
      const rows = await db.unsafe(
        'UPDATE issues SET snoozed_until = NULL WHERE project_id = $1 AND id = $2 RETURNING id',
        [projectId, issueId],
      )
      if (!rows?.length)
        return json({ error: 'not found' }, 404)
      return json({ ok: true, snoozed_until: null })
    }
    const until = snoozedUntil(key)
    if (!until)
      return json({ error: 'invalid snooze duration' }, 400)
    const rows = await db.unsafe(
      `UPDATE issues SET snoozed_until = $1, status = 'unresolved' WHERE project_id = $2 AND id = $3 RETURNING id`,
      [until, projectId, issueId],
    )
    if (!rows?.length)
      return json({ error: 'not found' }, 404)
    return json({ ok: true, snoozed_until: until })
  }

  const status = request.jsonBody?.status ?? 'resolved'
  const { response, updated } = await changeIssueStatuses(request, projectId, ids, status)
  if (response.status !== 200)
    return response
  // One issue asked for, so one that is not this project's is a 404 rather
  // than a 200 carrying an empty list.
  if (!updated.includes(issueId))
    return json({ error: 'not found' }, 404)
  return json({ ok: true, issue: { id: issueId, status } })
}

async function bulkTriageIssues(request: any): Promise<Response> {
  const ids = bulkIssueIds(request.jsonBody?.ids)
  if (!ids)
    return json({ error: `ids must be a list of 1 to ${MAX_BULK_TRIAGE} issue ids` }, 400)
  const { response } = await changeIssueStatuses(request, String(request.params.projectId ?? ''), ids, request.jsonBody?.status ?? 'resolved')
  return response
}

// ---------------------------------------------------------------------------
// SDK + health
// ---------------------------------------------------------------------------

// Registered twice, and both are load-bearing.
//
// The public origin routes `/api/*` to this server and EVERYTHING else to the
// web app, so a bare GET like `/sdk.js` never arrives here in production — it
// reaches the page handler, finds no page, and answers the 404 HTML document.
// Verified against bughq.org: `GET /sdk.js` returned `text/html` where a
// customer's browser expected JavaScript, so every snippet this app generates
// for a `javascript` project has been loading an error page. `/health` and
// `/join/{token}` were unreachable the same way.
//
// POSTs are unaffected, which is why ingest itself was fine: `POST /errors`
// answers correctly on the public origin today.
//
// The bare paths stay for direct access to this server (local dev, the health
// probe on the box, anything talking to :3108) — they cost nothing and removing
// them would break those.
function sdkScript(request: any): Response {
  // The PUBLIC origin, not the request's. Behind the reverse proxy `request.url`
  // is the loopback address the proxy dialled, so this baked
  // `fetch('http://127.0.0.1:3023/errors')` into the script served to real
  // browsers — verified on bughq.org, which is a URL a customer's machine can
  // only ever fail to reach. ingestUrl() is APP_URL in production and the local
  // ingest port in dev; the request origin stays as the last resort for a
  // deployment that configures neither.
  const origin = ingestUrl() || new URL(request.url).origin
  // eslint-disable pickier/no-unused-vars -- the string below is the browser SDK source (a template literal), not real declarations; pickier's token scan misreads its `var`/`function` tokens.
  const script = `(function(){
  var s=document.currentScript,project=s&&s.getAttribute('data-project'),key=s&&s.getAttribute('data-key');
  if(!key)return;
  var release=s&&s.getAttribute('data-release'),env=s&&s.getAttribute('data-environment'),fw=s&&s.getAttribute('data-framework');
  function post(path,payload){try{
    fetch('${origin}'+path,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-BugHQ-Key':key},body:JSON.stringify(payload)});
  }catch(_){}}
  function report(err,extra){try{
    var e=err&&err.error?err.error:err;
    post('/errors',{project:project||undefined,type:(e&&e.name)||'Error',message:(e&&e.message)||String(e),
      stack:e&&e.stack,url:location.href,release:release||undefined,environment:env||undefined,
      framework:fw||'script',timestamp:new Date().toISOString(),
      sdk:{name:'bughq.js.loader',version:'0.3.0'},extra:extra||null});
  }catch(_){}}
  window.addEventListener('error',function(ev){report(ev)});
  window.addEventListener('unhandledrejection',function(ev){report(ev.reason||ev)});
  window.bughq={
    capture:function(err,extra){report(err,extra)},
    captureFeedback:function(fb){if(!fb||!fb.message)return;post('/api/feedback',{project:project||undefined,issue_id:fb.issueId||undefined,event_id:fb.eventId||undefined,name:fb.name||undefined,email:fb.email||undefined,message:fb.message,url:location.href})},
    startTransaction:function(name,op){var t0=Date.now();return{finish:function(status,measurements,spans){post('/api/traces',{project:project||undefined,name:name||location.pathname,op:op||'pageload',status:status||'ok',duration_ms:Math.max(0,Date.now()-t0),environment:env||'production',release:release||undefined,url:location.href,measurements:measurements||undefined,spans:spans||[]})}}},
    checkIn:function(slug,status,durationMs){if(!slug)return;post('/api/monitors/'+encodeURIComponent(slug)+'/checkins',{project:project||undefined,status:status||'ok',duration_ms:durationMs,environment:env||'production'})},
    captureReplay:function(sessionId,events,issueId){post('/api/replays',{project:project||undefined,session_id:sessionId,issue_id:issueId||undefined,events:events||[],url:location.href,environment:env||'production',release:release||undefined})}
  };
})();`
  return new Response(script, {
    headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...CORS },
  })
}

function desktopSdkScript(request: any): Response {
  const origin = ingestUrl() || new URL(request.url).origin
  return new Response(buildDesktopSdkScript(origin), {
    headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...CORS },
  })
}


/**
 * SDK heartbeat. "A client for this project loaded and identified itself."
 *
 * This exists because an empty dashboard is otherwise unfalsifiable: a project
 * with no issues looks identical whether the app is healthy or the SDK never
 * ran — wrong key, blocked by CORS, module gated off, a build shipped without
 * the env var. Every one of those reads as "nothing is broken".
 *
 * Deliberately NOT an event. It is not metered against the plan's event
 * allowance, creates no issue, and carries no URL, user or session — only which
 * SDK, which version, which environment and which release. At most one per
 * browser per day, and the SDK ignores the response entirely.
 *
 * Authorised by ingest key alone, exactly like POST /errors, and answers 204 in
 * every case including an unknown key: a heartbeat that told a caller whether a
 * key was valid would be a free oracle for guessing keys.
 */
const HELLO_DEBOUNCE_MS = 5 * 60_000
const HELLO_CACHE_MAX = 4096
const helloWrittenAt = new Map<string, number>()

async function sdkHello(request: any): Promise<Response> {
  const body = request.jsonBody ?? {}
  const key = request.headers?.get('x-bughq-key') ?? body.key ?? null
  const ip = clientIp(request)
  // Same limiter as the ingest, its own bucket. Generous because a healthy
  // fleet sends one per browser per day; tight enough that this cannot be used
  // to enumerate keys.
  const limit = await rateLimit(`hello:${ip}`, 60, RATE_WINDOW_MS)
  if (!limit.ok)
    return new Response(null, { status: 204, headers: CORS })

  if (key) {
    const sdkName = col255(String(body.sdk?.name ?? '')).slice(0, 64) || null
    const sdkVersion = col255(String(body.sdk?.version ?? '')).slice(0, 32) || null
    const environment = col255(String(body.environment ?? '')).slice(0, 64) || null
    const release = col255(String(body.release ?? '')).slice(0, 128) || null
    const helloSig = `${key}|${sdkName ?? ''}|${sdkVersion ?? ''}|${environment ?? ''}|${release ?? ''}`
    const nowMs = Date.now()
    const lastWrite = helloWrittenAt.get(helloSig)
    if (!lastWrite || nowMs - lastWrite >= HELLO_DEBOUNCE_MS) {
      if (helloWrittenAt.size >= HELLO_CACHE_MAX) {
        const oldest = helloWrittenAt.keys().next().value
        if (oldest !== undefined)
          helloWrittenAt.delete(oldest)
      }
      helloWrittenAt.set(helloSig, nowMs)
      try {
        await db.unsafe(
          `UPDATE projects SET last_sdk_at = NOW(), last_sdk_name = $2, last_sdk_version = $3,
                               last_environment = $4, last_release = $5
            WHERE ingest_key = $1
              AND (last_sdk_at IS NULL OR last_sdk_at < NOW() - INTERVAL '5 minutes'
                   OR last_release IS DISTINCT FROM $5 OR last_sdk_version IS DISTINCT FROM $3)`,
          [String(key), sdkName, sdkVersion, environment, release],
        )
      }
      catch (err) {
        helloWrittenAt.delete(helloSig)
        // Bookkeeping must never fail a client's boot path.
        console.error('[hello] could not record heartbeat:', err instanceof Error ? err.message : err)
      }
    }
  }
  // 204 regardless — see the note above about not confirming keys.
  return new Response(null, { status: 204, headers: CORS })
}


// Same reachability split as /sdk.js above: /api/health is the one an uptime
// check on the public origin can actually see.
//
// These used to answer a literal `{ status: 'ok' }`, which is an endpoint that
// cannot fail — 200 with the database down and every page 500ing. See
// app/Support/health.ts for what replaced it and why.

function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS })
}

const ERROR_HANDLERS = {
  'cors': corsPreflight,
  'ingest': errorIngest,
  'ingest.batch': errorBatchIngest,
  'sentry.envelope': sentryEnvelopeIngest,
  'sentry.store': sentryStoreIngest,
  'sessions.ingest': sessionIngest,
  'issues.list': listProjectIssues,
  'issues.show': showIssue,
  'issues.prompt': showIssuePrompt,
  'issues.resolve': resolveIssue,
  'issues.status-form': updateIssueStatusForm,
  'issues.triage': triageIssue,
  'issues.triage-bulk': bulkTriageIssues,
  'sdk.script': sdkScript,
  'sdk.desktop-script': desktopSdkScript,
  'sdk.hello': sdkHello,
} as const

export type ErrorOperation = keyof typeof ERROR_HANDLERS

export async function handleError(request: any, operation: ErrorOperation): Promise<Response> {
  return ERROR_HANDLERS[operation](request)
}
