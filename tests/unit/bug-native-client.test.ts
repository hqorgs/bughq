import { describe, expect, it } from 'bun:test'
import { fetchBugDashboard, formatCount, maskBugKey, normalizeBugHost, normalizeIssue, summarizeIssueCounts, verifyAndSaveKey } from '../../resources/native/bug-client'

describe('BugHQ native client', () => {
  it('normalizes hosts and masks keys', () => {
    expect(normalizeBugHost('bughq.org')).toBe('https://bughq.org')
    expect(maskBugKey('bhq_read_1234567890abcd')).toBe('bhq_read_1...abcd')
    expect(formatCount(2400)).toBe('2.4k')
  })

  it('classifies actively snoozed issues separately from unresolved and wakes expired snoozes', () => {
    const future = new Date(Date.now() + 3_600_000).toISOString()
    const past = new Date(Date.now() - 3_600_000).toISOString()
    const snoozed = normalizeIssue({ id: '1', title: 'Snoozed', status: 'unresolved', count: 5, snoozed_until: future })
    const expired = normalizeIssue({ id: '2', title: 'Awake', status: 'unresolved', count: 3, snoozed_until: past })
    const resolved = normalizeIssue({ id: '3', title: 'Done', status: 'resolved', count: 2, snoozed_until: future })

    expect(snoozed.status).toBe('snoozed')
    expect(expired.status).toBe('unresolved')
    expect(resolved.status).toBe('resolved')

    expect(summarizeIssueCounts([snoozed, expired, resolved])).toEqual({
      total: 3,
      unresolved: 1,
      resolved: 1,
      ignored: 0,
      snoozed: 1,
      events: 10,
    })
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
