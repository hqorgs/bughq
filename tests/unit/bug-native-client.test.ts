import { afterEach, describe, expect, it } from 'bun:test'
import {
  buildStacksEnvSnippet,
  clearNativeClientCaches,
  fetchBugDashboard,
  formatCount,
  loadCachedDashboard,
  loadCachedLocalCapabilities,
  maskBugKey,
  maskProjectSentryDsn,
  normalizeBugHost,
  normalizeIssue,
  peekLocalSourceSnippet,
  saveCachedDashboard,
  summarizeIssueCounts,
  verifyAndSaveKey,
} from '../../resources/native/bug-client'

const host = globalThis as Record<string, any>
const origCraft = host.craft

afterEach(() => {
  host.craft = origCraft
  clearNativeClientCaches()
})

describe('BugHQ native client', () => {
  it('normalizes hosts, masks keys and Sentry DSNs, and formats Stacks env snippets', () => {
    expect(normalizeBugHost('bughq.org')).toBe('https://bughq.org')
    expect(maskBugKey('bhq_read_1234567890abcd')).toBe('bhq_read_1...abcd')
    expect(formatCount(2400)).toBe('2.4k')

    const profile = {
      id: 'p1',
      name: 'Openfarm',
      url: 'https://bughq.org',
      project: 'stacks-56d0ce',
      readKey: 'caef038adbae2b7de936086d28ddbfd39fc081ba3b66',
      createdAt: '2026-12-01T00:00:00Z',
    }
    expect(maskProjectSentryDsn(profile)).toBe('https://caef038adb...3b66@bughq.org/stacks-56d0ce')
    expect(buildStacksEnvSnippet(profile)).toBe(
      'BUGHQ_URL=https://bughq.org\nBUGHQ_PROJECT_ID=stacks-56d0ce\nBUGHQ_READ_KEY=caef038adbae2b7de936086d28ddbfd39fc081ba3b66',
    )
  })

  it('persists and hydrates stale-while-revalidate dashboard snapshots per profile', () => {
    const store = new Map<string, string>()
    host.craft = {
      storage: {
        getSync: (k: string) => store.get(k) ?? null,
        setSync: (k: string, v: string) => store.set(k, v),
      },
    }
    const sample = normalizeIssue({ id: 'iss_1', title: 'RangeError: max depth', status: 'unresolved', count: 5 })
    saveCachedDashboard('prof_a', {
      issues: [sample],
      usage: [{ label: 'Events', used: 5, limit: 1000 }],
      counts: summarizeIssueCounts([sample]),
      fetchedAt: '6:30 PM',
    })
    const loaded = loadCachedDashboard('prof_a')
    expect(loaded).not.toBeNull()
    expect(loaded?.issues).toHaveLength(1)
    expect(loaded?.counts.events).toBe(5)
    expect(loaded?.fetchedAt).toBe('6:30 PM')
    expect(loadCachedDashboard('prof_missing')).toBeNull()

    // Caps persisted snapshot to 120 issues to keep native storage fast.
    const many = Array.from({ length: 150 }, (_, idx) => normalizeIssue({ id: `iss_${idx}`, title: `Err ${idx}`, status: 'unresolved', count: 1 }))
    saveCachedDashboard('prof_many', {
      issues: many,
      usage: [],
      counts: summarizeIssueCounts(many),
      fetchedAt: '6:35 PM',
    })
    expect(loadCachedDashboard('prof_many')?.issues).toHaveLength(120)

    // Gracefully ignores corrupted cache payloads.
    store.set('bughq:cache:dashboard:prof_bad', '{not-valid-json')
    expect(loadCachedDashboard('prof_bad')).toBeNull()
  })

  it('hydrates shared local capabilities from Craft storage and ignores stale or malformed payloads', () => {
    const store = new Map<string, string>()
    host.craft = {
      storage: {
        getSync: (k: string) => store.get(k) ?? null,
        setSync: (k: string, v: string) => store.set(k, v),
      },
    }
    expect(loadCachedLocalCapabilities()).toBeNull()

    // Valid fresh payload hydrates cleanly across windows.
    const fresh = {
      at: Date.now() - 10_000,
      value: {
        editors: ['zed', 'antigravity'],
        aiClis: ['claude', 'codex'],
        terminals: ['ghostty'],
        antigravityApp: true,
        homeDir: '/Users/tester',
        tzOffsetMinutes: -480,
      },
    }
    store.set('bughq.native.capsCache.v1', JSON.stringify(fresh))
    const loaded = loadCachedLocalCapabilities()
    expect(loaded).not.toBeNull()
    expect(loaded?.editors).toEqual(['zed', 'antigravity'])
    expect(loaded?.aiClis).toEqual(['claude', 'codex'])
    expect(loaded?.antigravityApp).toBe(true)

    // Expired payload (> 5 min TTL) returns null after cache clear.
    clearNativeClientCaches()
    store.set('bughq.native.capsCache.v1', JSON.stringify({ ...fresh, at: Date.now() - 10 * 60_000 }))
    expect(loadCachedLocalCapabilities()).toBeNull()

    // Corrupted JSON returns null safely.
    clearNativeClientCaches()
    store.set('bughq.native.capsCache.v1', '{broken')
    expect(loadCachedLocalCapabilities()).toBeNull()
  })

  it('handles null profiles and trailing host slashes in DSN and Stacks env helpers', () => {
    expect(maskProjectSentryDsn(null)).toBe('')
    expect(buildStacksEnvSnippet(null)).toBe('')
    const trailing = {
      id: 'p2',
      name: 'API',
      url: 'https://bughq.org///',
      project: 'api-prod',
      readKey: 'bhq_read_1234567890abcd',
      createdAt: '2026-12-01T00:00:00Z',
    }
    expect(maskProjectSentryDsn(trailing)).toBe('https://bhq_read_1...abcd@bughq.org/api-prod')
    expect(buildStacksEnvSnippet(trailing)).toContain('BUGHQ_URL=https://bughq.org\n')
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

  it('peeks local source snippet cache synchronously with clean misses and empty-path hits', () => {
    expect(peekLocalSourceSnippet('', 1)).toEqual({ hit: true, value: null })
    expect(peekLocalSourceSnippet('/app/missing.ts', 12, '/app', 5)).toEqual({ hit: false, value: null })
  })
})
