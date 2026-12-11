import { describe, expect, it } from 'bun:test'
import { fetchBugDashboard, formatCount, maskBugKey, normalizeBugHost, verifyAndSaveKey } from '../../resources/native/bug-client'

describe('BugHQ native client', () => {
  it('normalizes hosts and masks keys', () => {
    expect(normalizeBugHost('bughq.org')).toBe('https://bughq.org')
    expect(maskBugKey('bhq_read_1234567890abcd')).toBe('bhq_read_1...abcd')
    expect(formatCount(2400)).toBe('2.4k')
  })

  it('verifies project key and fetches issues and usage', async () => {
    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('/api/projects/web/issues')) {
        return Response.json([
          { id: '1', title: 'TypeError: undefined', culprit: 'app.ts', level: 'error', status: 'unresolved', count: 12 },
        ])
      }
      if (url.endsWith('/api/v1/usage')) {
        return Response.json({ meters: [{ label: 'Events', used: 120, limit: 10000 }] })
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    const saved = await verifyAndSaveKey('https://bughq.org', 'web', 'bhq_read_secret1234', 'Web', fetcher)
    expect(saved.profile.project).toBe('web')
    expect(saved.issues).toHaveLength(1)

    const dash = await fetchBugDashboard(saved.profile, fetcher)
    expect(dash.counts.unresolved).toBe(1)
    expect(dash.counts.events).toBe(12)
    expect(dash.usage[0]?.used).toBe(120)
  })
})
