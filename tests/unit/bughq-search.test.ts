import { describe, expect, it } from 'bun:test'
import {
  buildIssueSparkline,
  matchesIssueSearchQuery,
  normalizeSparklineBuckets,
  parseIssueSearchQuery,
} from '../../resources/functions/bughq-search'

describe('Sentry-style structured issue search and sparklines', () => {
  it('parses filters, negations, quoted phrases, and free text terms', () => {
    const parsed = parseIssueSearchQuery('is:unresolved level:fatal !culprit:vendor assigned:me count:>10 "maximum depth"')
    expect(parsed.filters).toEqual([
      { key: 'is', value: 'unresolved', negated: false },
      { key: 'level', value: 'fatal', negated: false },
      { key: 'culprit', value: 'vendor', negated: true },
      { key: 'assigned', value: 'me', negated: false },
      { key: 'count', value: '>10', negated: false },
    ])
    expect(parsed.textTerms).toEqual(['maximum depth'])
  })

  it('evaluates structured search queries against issues accurately', () => {
    const issue = {
      title: 'RangeError: Resource serialization exceeded the maximum depth',
      errorType: 'RangeError',
      culprit: 'app/Actions/Order.ts:42',
      level: 'fatal',
      status: 'unresolved',
      priority: 'high',
      assigneeEmail: 'chris@bughq.org',
      count: 42,
    }
    expect(matchesIssueSearchQuery(issue, 'is:unresolved level:fatal priority:high assigned:me count:>=20 "maximum depth"', {
      currentUserEmail: 'chris@bughq.org',
    })).toBe(true)
    expect(matchesIssueSearchQuery(issue, 'is:unassigned')).toBe(false)
    expect(matchesIssueSearchQuery(issue, '!level:fatal')).toBe(false)
    expect(matchesIssueSearchQuery(issue, '!culprit:vendor type:RangeError')).toBe(true)
  })

  it('computes 24h sparkline buckets and normalized heights', () => {
    const now = Date.parse('2026-12-13T20:00:00.000Z')
    const spark = buildIssueSparkline([
      '2026-12-13T19:45:00.000Z',
      '2026-12-13T19:30:00.000Z',
      '2026-12-13T18:10:00.000Z',
      '2026-12-10T00:00:00.000Z', // outside 24h window
    ], 24, 24, now)
    expect(spark.buckets).toHaveLength(24)
    expect(spark.total).toBe(3)
    expect(spark.max).toBe(2)
    expect(spark.buckets[23]).toBe(2)
    expect(spark.buckets[22]).toBe(1)
    expect(spark.heights[23]).toBe(100)
    expect(spark.heights[22]).toBe(50)

    const norm = normalizeSparklineBuckets([0, 0, 5, 10])
    expect(norm.heights).toEqual([6, 6, 50, 100])
  })
})
