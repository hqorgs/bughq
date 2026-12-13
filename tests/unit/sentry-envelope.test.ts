import { describe, expect, it } from 'bun:test'
import {
  buildSentryDsn,
  extractSentryKey,
  normalizeSentryEvent,
  normalizeSentrySession,
  parseSentryEnvelope,
} from '../../app/Errors/sentry-envelope'

describe('Sentry DSN & Envelope drop-in compatibility', () => {
  it('builds a valid Sentry DSN and extracts sentry_key from X-Sentry-Auth, query, Basic auth, and DSN', () => {
    const dsn = buildSentryDsn('https://bughq.org/', 'bhq_pub_12345', 'stacks-app')
    expect(dsn).toBe('https://bhq_pub_12345@bughq.org/stacks-app')

    expect(extractSentryKey({
      headers: new Headers({ 'x-sentry-auth': 'Sentry sentry_version=7, sentry_key=bhq_pub_12345, sentry_client=sentry.javascript.browser/8.0.0' }),
    })).toBe('bhq_pub_12345')

    expect(extractSentryKey({
      url: 'https://bughq.org/api/stacks-app/envelope/?sentry_key=bhq_q_999&sentry_version=7',
    })).toBe('bhq_q_999')

    expect(extractSentryKey({
      headers: new Headers({ authorization: `Basic ${Buffer.from('bhq_basic_key:').toString('base64')}` }),
    })).toBe('bhq_basic_key')

    expect(extractSentryKey({ dsn })).toBe('bhq_pub_12345')
  })

  it('parses multi-item binary-safe Sentry Envelopes with length headers and newline items', () => {
    const eventPayload = JSON.stringify({
      event_id: 'abc123def456',
      level: 'fatal',
      release: '2.4.0',
      environment: 'production',
      exception: {
        values: [
          {
            type: 'DatabaseError',
            value: 'deadlock detected',
            stacktrace: {
              frames: [
                { filename: 'node_modules/pg/index.js', function: 'query', lineno: 40, colno: 5 },
                { filename: 'app/Actions/Checkout.ts', function: 'chargeOrder', lineno: 88, colno: 14 },
              ],
            },
          },
        ],
      },
      tags: [['region', 'us-west-2']],
      breadcrumbs: { values: [{ category: 'http', message: 'POST /checkout', level: 'info', timestamp: 1734100000 }] },
      contexts: { trace: { trace_id: 'tr_99887766' }, browser: { name: 'Chrome', version: '131' } },
      request: { url: 'https://app.example.com/checkout', method: 'POST' },
    })
    const sessionPayload = JSON.stringify({
      sid: 'sess_12345678',
      status: 'crashed',
      errors: 1,
      attrs: { release: '2.4.0', environment: 'production' },
    })
    const attachmentBytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0A, 0x00, 0x01])

    const parts = [
      new TextEncoder().encode(`${JSON.stringify({ event_id: 'abc123def456', dsn: 'https://k@bughq.org/p1', sdk: { name: 'sentry.javascript.browser', version: '8.0.0' } })}\n`),
      new TextEncoder().encode(`${JSON.stringify({ type: 'event', length: Buffer.byteLength(eventPayload) })}\n`),
      new TextEncoder().encode(`${eventPayload}\n`),
      new TextEncoder().encode(`${JSON.stringify({ type: 'session' })}\n`),
      new TextEncoder().encode(`${sessionPayload}\n`),
      new TextEncoder().encode(`${JSON.stringify({ type: 'attachment', filename: 'shot.png', content_type: 'image/png', length: attachmentBytes.byteLength })}\n`),
      attachmentBytes,
      new TextEncoder().encode('\n'),
    ]
    const total = parts.reduce((acc, p) => acc + p.byteLength, 0)
    const combined = new Uint8Array(total)
    let offset = 0
    for (const p of parts) {
      combined.set(p, offset)
      offset += p.byteLength
    }

    const parsed = parseSentryEnvelope(combined)
    expect(parsed).not.toBeNull()
    expect(parsed?.header.event_id).toBe('abc123def456')
    expect(parsed?.items).toHaveLength(3)
    expect(parsed?.items[0]?.header.type).toBe('event')
    expect(parsed?.items[1]?.header.type).toBe('session')
    expect(parsed?.items[2]?.header.type).toBe('attachment')
    expect(parsed?.items[2]?.payload).toEqual(attachmentBytes)

    const norm = normalizeSentryEvent(parsed!.items[0]!.json!, parsed!.header)
    expect(norm.eventId).toBe('abc123def456')
    expect(norm.parsed.errorType).toBe('DatabaseError')
    expect(norm.parsed.message).toBe('deadlock detected')
    // Sentry sends frames bottom-to-top, so normalized stack must put chargeOrder first!
    const stackLines = norm.parsed.stack!.split('\n')
    expect(stackLines[1]).toContain('chargeOrder (app/Actions/Checkout.ts:88:14)')
    expect(norm.body.tags).toEqual({ region: 'us-west-2' })
    expect(norm.body.traceId).toBe('tr_99887766')
    expect(norm.body.browser).toBe('Chrome 131')
    expect(norm.body.url).toBe('https://app.example.com/checkout')

    const sess = normalizeSentrySession(parsed!.items[1]!.json!)
    expect(sess?.id).toBe('sess_12345678')
    expect(sess?.status).toBe('crashed')
    expect(sess?.release).toBe('2.4.0')
  })
})
