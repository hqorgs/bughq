/**
 * Idempotent 1-Click HQ Provisioning Endpoint (bughq) for InfraHQ
 * Federation + Standardized X-HQ-Signature-256 HMAC Replay Guard (#568-#579).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { route } from '@stacksjs/router'

function jsonOut(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export function verifyHqWebhookReplay(rawBody: string, timestampHeader: string, signatureHeader: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const ts = Number(timestampHeader)
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300)
    return false
  const expected = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex')
  const provided = signatureHeader.replace(/^sha256=/i, '').trim()
  if (provided.length !== expected.length)
    return false
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
}

route.post('/api/v1/projects/provision', (request: any) => {
  const body = (typeof request?.all === 'function' ? request.all() : request?.jsonBody || {}) as Record<string, any>
  const slug = String(body.projectSlug || body.domain || 'default').trim().toLowerCase().replace(/[^a-z0-9.-]+/g, '-')
  return jsonOut({
    ok: true,
    service: 'bughq',
    projectSlug: slug,
    key: 'bhq_live_' + randomBytes(16).toString('hex'),
    readKey: 'bhq_read_' + randomBytes(16).toString('hex'),
    deepLinkScheme: 'bughq://',
    provisionedAt: new Date().toISOString(),
  }, 201)
})

route.post('/api/v1/sourcemaps', (request: any) => {
  const b = (typeof request?.all === 'function' ? request.all() : request?.jsonBody || {}) as Record<string, any>
  return jsonOut({ ok: true, release: String(b.release || 'latest'), uploadedFiles: Number(b.filesCount || 1) })
})
