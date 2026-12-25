/**
 * Idempotent 1-Click HQ Provisioning Endpoint (bughq) for InfraHQ
 * Federation + Standardized X-HQ-Signature-256 HMAC Replay Guard (#568-#579).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { route } from '@stacksjs/router'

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

route.post('/api/v1/projects/provision', 'Actions/Hq/ProvisionProjectAction')
route.post('/api/v1/sourcemaps', 'Actions/Hq/CreateSourcemapAction')
