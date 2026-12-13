import { describe, expect, it } from 'bun:test'
import {
  compareReleaseVersions,
  computeTagDistributions,
  matchOwnershipRule,
  parseCodeowners,
  shouldReopenForRelease,
} from '../../app/Errors/workflow'

describe('issue workflow: resolve-in-release, CODEOWNERS auto-assignment, and tag distributions', () => {
  it('compares semver releases and blocks stale releases from falsely reopening resolved issues', () => {
    expect(compareReleaseVersions('1.2.1', '1.2.0')).toBeGreaterThan(0)
    expect(compareReleaseVersions('1.10.0', '1.2.0')).toBeGreaterThan(0)
    expect(compareReleaseVersions('v1.0.0', '1.0.0')).toBe(0)

    // Resolved in 1.2.0: events from 1.1.9 or 1.2.0 stay resolved, 1.2.1 triggers regression
    expect(shouldReopenForRelease('1.2.0', '1.1.9')).toBe(false)
    expect(shouldReopenForRelease('1.2.0', '1.2.0')).toBe(false)
    expect(shouldReopenForRelease('1.2.0', '1.2.1')).toBe(true)
    expect(shouldReopenForRelease('next', '1.0.0', '1.0.0')).toBe(false)
    expect(shouldReopenForRelease('next', '1.0.1', '1.0.0')).toBe(true)
    expect(shouldReopenForRelease(null, '1.0.0')).toBe(true)
  })

  it('parses CODEOWNERS and matches path, tag, url, and type ownership rules by priority', () => {
    const parsed = parseCodeowners(`
# Default owners
* @eng-team
app/Actions/Payment/** payments@bughq.org
app/Desktop/** desktop@bughq.org
    `)
    expect(parsed).toHaveLength(3)
    const matchPayment = matchOwnershipRule(parsed, { culprit: 'chargeCard (app/Actions/Payment/Stripe.ts:44)' })
    expect(matchPayment?.ownerEmail).toBe('payments@bughq.org')

    const tagRule = matchOwnershipRule([
      { matcherType: 'tag', pattern: 'region:eu-west-1', ownerEmail: 'eu-oncall@bughq.org', priority: 10 },
      { matcherType: 'url', pattern: '/api/billing', ownerEmail: 'billing@bughq.org', priority: 5 },
    ], {
      tags: { region: 'eu-west-1' },
      url: 'https://bughq.org/api/billing/checkout',
    })
    expect(tagRule?.ownerEmail).toBe('eu-oncall@bughq.org')
  })

  it('computes tag value distributions with counts and percentages', () => {
    const dist = computeTagDistributions([
      { environment: 'production', release: '1.0.0', browser: 'Chrome', metadata: JSON.stringify({ tags: { tier: 'pro' } }) },
      { environment: 'production', release: '1.0.0', browser: 'Safari', metadata: JSON.stringify({ tags: { tier: 'pro' } }) },
      { environment: 'staging', release: '1.0.1', browser: 'Chrome', metadata: JSON.stringify({ tags: { tier: 'free' } }) },
    ])
    const env = dist.find(d => d.key === 'environment')
    expect(env?.total).toBe(3)
    expect(env?.topValues[0]).toEqual({ value: 'production', count: 2, pct: 67 })
    const tier = dist.find(d => d.key === 'tier')
    expect(tier?.topValues[0]).toEqual({ value: 'pro', count: 2, pct: 67 })
  })
})
