/**
 * Session Replay (with rage-click / dead-click analysis and privacy masking),
 * User Feedback, and Event Attachments backed by `@stacksjs/storage`.
 */

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import process from 'node:process'
import { LocalStorageAdapter } from '@stacksjs/storage'
import { db } from '@stacksjs/database'
import { randomId } from '../Errors/fingerprint'
import { scrubDesktopText } from '../Errors/scrub'

export interface ReplayTimelineEvent {
  type: 'click' | 'input' | 'navigation' | 'console' | 'network' | 'error' | 'mutation' | 'scroll' | string
  timestamp: number
  target?: string
  value?: string
  message?: string
  url?: string
  status?: number
}

export interface ReplayMetrics {
  durationMs: number
  clickCount: number
  errorCount: number
  rageClicks: number
  deadClicks: number
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const SENSITIVE_INPUT_RE = /password|passwd|secret|token|card|cvv|ssn|email/i

let storageAdapter: LocalStorageAdapter | null = null

export function getBugHqBlobStorage(rootDir?: string): LocalStorageAdapter {
  if (rootDir)
    return new LocalStorageAdapter({ root: rootDir })
  if (!storageAdapter) {
    const dir = process.env.BUGHQ_BLOB_DIR || join(process.cwd(), 'storage/app/bughq-blobs')
    storageAdapter = new LocalStorageAdapter({ root: dir })
  }
  return storageAdapter
}

export function sanitizeBlobFilename(raw: string): string {
  const base = String(raw || 'attachment.bin').replace(/^.*[/\\]/, '').replace(/[^a-zA-Z0-9._-]+/g, '_')
  return base.slice(0, 128) || 'attachment.bin'
}

/** Mask sensitive input values and scrub secrets inside replay timeline events. */
export function maskReplayEvents(events: ReplayTimelineEvent[]): ReplayTimelineEvent[] {
  return events.slice(0, 500).map((ev) => {
    const next = { ...ev }
    if (ev.type === 'input' && ev.value != null) {
      if (!ev.target || SENSITIVE_INPUT_RE.test(ev.target))
        next.value = '[masked]'
      else
        next.value = scrubDesktopText(String(ev.value)).replace(/[A-Za-z0-9]/g, '*')
    }
    if (ev.message)
      next.message = scrubDesktopText(String(ev.message)).slice(0, 500)
    return next
  })
}

/**
 * Analyze a replay segment for click counts, errors, rage clicks (>= 3 clicks
 * on the same selector within 1.5s), and dead clicks (clicks with no DOM,
 * navigation, or network reaction within 2s).
 */
export function analyzeReplayEvents(events: ReplayTimelineEvent[]): ReplayMetrics {
  if (!Array.isArray(events) || events.length === 0)
    return { durationMs: 0, clickCount: 0, errorCount: 0, rageClicks: 0, deadClicks: 0 }

  const sorted = [...events].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0))
  const firstTs = Number(sorted[0]?.timestamp) || 0
  const lastTs = Number(sorted[sorted.length - 1]?.timestamp) || firstTs
  const durationMs = Math.max(0, lastTs - firstTs)

  let clickCount = 0
  let errorCount = 0
  let rageClicks = 0
  let deadClicks = 0
  const recentClicksByTarget = new Map<string, number[]>()

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i]!
    const ts = Number(ev.timestamp) || 0
    if (ev.type === 'error')
      errorCount++
    if (ev.type !== 'click')
      continue
    clickCount++
    const target = String(ev.target || 'unknown')
    const history = (recentClicksByTarget.get(target) ?? []).filter(prev => ts - prev <= 1500)
    history.push(ts)
    if (history.length === 3) {
      rageClicks++
    }
    recentClicksByTarget.set(target, history)

    // Dead click: no mutation, navigation, or network response within 2s after click
    let hadReaction = false
    for (let j = i + 1; j < sorted.length; j++) {
      const follow = sorted[j]!
      const followTs = Number(follow.timestamp) || 0
      if (followTs - ts > 2000)
        break
      if (follow.type === 'mutation' || follow.type === 'navigation' || follow.type === 'network') {
        hadReaction = true
        break
      }
    }
    if (!hadReaction && i < sorted.length - 1)
      deadClicks++
  }

  return { durationMs, clickCount, errorCount, rageClicks, deadClicks }
}

/** Store a binary event attachment safely using `@stacksjs/storage` `LocalStorageAdapter`. */
export async function storeAttachmentBlob(
  projectId: string,
  filename: string,
  bytes: Uint8Array,
  adapter = getBugHqBlobStorage(),
): Promise<{ storageKey: string, sha256: string, byteSize: number, safeFilename: string }> {
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES)
    throw new Error(`Attachment exceeds ${MAX_ATTACHMENT_BYTES} byte limit.`)
  const safeFilename = sanitizeBlobFilename(filename)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const safeProj = projectId.replace(/[^a-zA-Z0-9._-]+/g, '_')
  const storageKey = `attachments/${safeProj}/${sha256.slice(0, 16)}-${safeFilename}`
  await adapter.write(storageKey, bytes)
  return { storageKey, sha256, byteSize: bytes.byteLength, safeFilename }
}

export async function recordReplaySegment(projectId: string, body: Record<string, any>): Promise<{ replayId: string, segmentId: string, metrics: ReplayMetrics }> {
  const sessionId = String(body.session_id ?? body.sessionId ?? body.replay_id ?? randomId()).trim().slice(0, 128)
  const rawEvents: ReplayTimelineEvent[] = Array.isArray(body.events) ? body.events : []
  const masked = maskReplayEvents(rawEvents)
  const metrics = analyzeReplayEvents(masked)
  const segmentIndex = Math.max(0, Math.floor(Number(body.segment_index ?? body.segment_id ?? 0)) || 0)

  const replayRow = (await db.unsafe(
    `INSERT INTO session_replays (
       id, project_id, session_id, issue_id, url, environment, release, browser, os, user_id,
       duration_ms, error_count, click_count, dead_clicks, rage_clicks, segment_count
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1)
     ON CONFLICT (project_id, session_id) DO UPDATE SET
       issue_id = COALESCE(EXCLUDED.issue_id, session_replays.issue_id),
       duration_ms = GREATEST(session_replays.duration_ms, EXCLUDED.duration_ms),
       error_count = session_replays.error_count + EXCLUDED.error_count,
       click_count = session_replays.click_count + EXCLUDED.click_count,
       dead_clicks = session_replays.dead_clicks + EXCLUDED.dead_clicks,
       rage_clicks = session_replays.rage_clicks + EXCLUDED.rage_clicks,
       segment_count = session_replays.segment_count + 1,
       ended_at = NOW()
     RETURNING id`,
    [
      randomId(),
      projectId,
      sessionId,
      body.issue_id ?? null,
      body.url ? String(body.url).slice(0, 1000) : null,
      String(body.environment ?? 'production').slice(0, 64),
      body.release ? String(body.release).slice(0, 128) : null,
      body.browser ? String(body.browser).slice(0, 128) : null,
      body.os ? String(body.os).slice(0, 128) : null,
      body.user_id ? String(body.user_id).slice(0, 128) : null,
      metrics.durationMs,
      metrics.errorCount,
      metrics.clickCount,
      metrics.deadClicks,
      metrics.rageClicks,
    ],
  ))?.[0]

  const replayId = String(replayRow?.id ?? randomId())
  const segmentId = randomId()
  const serialized = JSON.stringify(masked)
  await db.unsafe(
    `INSERT INTO replay_segments (id, replay_id, project_id, segment_index, payload_json, byte_size)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [segmentId, replayId, projectId, segmentIndex, serialized, Buffer.byteLength(serialized)],
  )
  return { replayId, segmentId, metrics }
}

export async function recordUserFeedback(projectId: string, body: Record<string, any>): Promise<string> {
  const id = randomId()
  const message = scrubDesktopText(String(body.message ?? body.comments ?? '').trim().slice(0, 4000))
  await db.unsafe(
    `INSERT INTO user_feedback (id, project_id, issue_id, event_id, name, email, message, url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      projectId,
      body.issue_id ?? null,
      body.event_id ?? null,
      body.name ? String(body.name).trim().slice(0, 160) : null,
      body.email ? String(body.email).trim().slice(0, 255) : null,
      message,
      body.url ? String(body.url).trim().slice(0, 1000) : null,
    ],
  )
  return id
}

export async function recordEventAttachment(input: {
  projectId: string
  issueId?: string | null
  eventId: string
  filename: string
  contentType?: string
  bytes: Uint8Array
}): Promise<{ id: string, storageKey: string, sha256: string, byteSize: number }> {
  const stored = await storeAttachmentBlob(input.projectId, input.filename, input.bytes)
  const id = randomId()
  await db.unsafe(
    `INSERT INTO event_attachments (id, project_id, issue_id, event_id, filename, content_type, byte_size, storage_key, sha256)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      input.projectId,
      input.issueId ?? null,
      input.eventId,
      stored.safeFilename,
      String(input.contentType || 'application/octet-stream').slice(0, 128),
      stored.byteSize,
      stored.storageKey,
      stored.sha256,
    ],
  )
  return { id, storageKey: stored.storageKey, sha256: stored.sha256, byteSize: stored.byteSize }
}
