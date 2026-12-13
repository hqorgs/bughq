import { beforeEach, describe, expect, it } from 'bun:test'
import {
  applyServerPiiRules,
  checkSpikeProtection,
  evaluateFingerprintRules,
  evaluateInboundFilter,
  parseProjectIngestRules,
  resetSpikeProtection,
} from '../../app/Errors/inbound-filters'

describe('inbound filters, custom fingerprint rules, PII scrubbing, and spike protection', () => {
  beforeEach(() => resetSpikeProtection())

  it('drops bots, browser extensions, localhost, ignored messages/URLs/releases, and samples deterministically', () => {
    const rules = parseProjectIngestRules({
      dropBots: true,
      dropBrowserExtensions: true,
      dropLocalhost: true,
      dropLegacyBrowsers: true,
      ignoredMessages: ['ResizeObserver loop'],
      ignoredUrls: ['analytics\\.example\\.com'],
      ignoredReleases: ['0.0.1-dev'],
      sampleRate: 0.5,
    })

    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'boom', userAgent: 'Mozilla/5.0 Googlebot/2.1' }, 0.1))
      .toEqual({ allowed: false, reason: 'bot' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'boom', stack: 'at chrome-extension://abc/bg.js:1:1' }, 0.1))
      .toEqual({ allowed: false, reason: 'browser_extension' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'boom', url: 'http://localhost:3000/test' }, 0.1))
      .toEqual({ allowed: false, reason: 'localhost' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'ResizeObserver loop completed' }, 0.1))
      .toEqual({ allowed: false, reason: 'ignored_message' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'boom', url: 'https://analytics.example.com/p.js' }, 0.1))
      .toEqual({ allowed: false, reason: 'ignored_url' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'boom', release: '0.0.1-dev' }, 0.1))
      .toEqual({ allowed: false, reason: 'ignored_release' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'real bug', url: 'https://app.example.com' }, 0.8))
      .toEqual({ allowed: false, reason: 'sampled_out' })
    expect(evaluateInboundFilter(rules, { errorType: 'Error', message: 'real bug', url: 'https://app.example.com' }, 0.2))
      .toEqual({ allowed: true })
  })

  it('matches custom fingerprint rules and interpolates template variables', () => {
    const rules = parseProjectIngestRules({
      fingerprintRules: [
        {
          matchType: 'TimeoutError',
          matchEnvironment: 'production',
          fingerprint: ['timeout', '{{ culprit }}', '{{ environment }}'],
        },
      ],
    })
    expect(evaluateFingerprintRules(rules, {
      errorType: 'TimeoutError',
      message: 'request timed out after 5000ms',
      culprit: 'app/Actions/Checkout.ts',
      environment: 'production',
    })).toEqual(['timeout', 'app/Actions/Checkout.ts', 'production'])
    expect(evaluateFingerprintRules(rules, {
      errorType: 'TimeoutError',
      message: 'timeout',
      environment: 'staging',
    })).toBeNull()
  })

  it('scrubs emails, Luhn-valid credit cards, SSNs, IPs, custom fields, and custom regex patterns', () => {
    const rules = parseProjectIngestRules({
      piiRules: {
        scrubEmails: true,
        scrubCreditCards: true,
        scrubSsns: true,
        scrubIpAddresses: true,
        scrubFields: ['stripe_secret'],
        customPatterns: ['acct_[a-z0-9]+'],
      },
    })
    const scrubbed = applyServerPiiRules({
      msg: 'User alice@example.com from 192.168.1.42 with SSN 123-45-6789 card 4111-1111-1111-1111 acct_9988',
      stripe_secret: 'sk_live_abc',
      orderId: 12345678901234, // non-Luhn or safe number
    }, rules.piiRules)

    expect(scrubbed.msg).toContain('[email-redacted]')
    expect(scrubbed.msg).toContain('[ip-redacted]')
    expect(scrubbed.msg).toContain('[ssn-redacted]')
    expect(scrubbed.msg).toContain('[card-redacted]')
    expect(scrubbed.msg).toContain('[redacted]')
    expect(scrubbed.stripe_secret).toBe('[redacted]')
    expect(scrubbed.msg).not.toContain('alice@example.com')
    expect(scrubbed.msg).not.toContain('123-45-6789')
  })

  it('enforces per-project spike protection per 60s window', () => {
    const now = 1_700_000_000_000
    expect(checkSpikeProtection('proj-1', 2, now)).toBe(true)
    expect(checkSpikeProtection('proj-1', 2, now + 1000)).toBe(true)
    expect(checkSpikeProtection('proj-1', 2, now + 2000)).toBe(false)
    // Next minute window resets cleanly
    expect(checkSpikeProtection('proj-1', 2, now + 61_000)).toBe(true)
  })
})
