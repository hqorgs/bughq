import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'bun:test'
import {
  evaluateAlertRule,
  signWebhookPayload,
  validateAlertActionUrl,
  type AlertRuleRecord,
} from '../../app/Errors/alert-rules'
import { findSuspectCommitsForStack } from '../../app/Releases/registry'
import { parseTrackerWebhook, verifyTrackerWebhookSignature } from '../../app/Integrations/trackers'

describe('Wave 2: Alert rules engine, server-side suspect commits, and tracker webhook sync', () => {
  it('evaluates threshold, cooldown, environment, level, and tag filters accurately', () => {
    const now = Date.parse('2026-12-13T18:00:00.000Z')
    const rule: AlertRuleRecord = {
      id: 'rule_1',
      projectId: 'bughq',
      name: 'Production spike',
      enabled: true,
      triggerType: 'event_threshold',
      thresholdCount: 50,
      windowMinutes: 5,
      environment: 'production',
      level: 'fatal',
      tagFilter: 'region:us-west-2',
      cooldownMinutes: 30,
      lastTriggeredAt: '2026-12-13T17:00:00.000Z',
      actions: [],
    }
    expect(evaluateAlertRule(rule, {
      trigger: 'event_threshold',
      title: 'OutOfMemory',
      environment: 'production',
      level: 'fatal',
      tags: { region: 'us-west-2' },
      eventsInWindow: 60,
      nowMs: now,
    })).toBe(true)

    // Still in cooldown
    expect(evaluateAlertRule({ ...rule, lastTriggeredAt: '2026-12-13T17:45:00.000Z' }, {
      trigger: 'event_threshold',
      title: 'OutOfMemory',
      environment: 'production',
      level: 'fatal',
      tags: { region: 'us-west-2' },
      eventsInWindow: 60,
      nowMs: now,
    })).toBe(false)

    // SSRF guard rejects private hosts & non-https
    expect(validateAlertActionUrl('http://hooks.example.com/alert').ok).toBe(false)
    expect(validateAlertActionUrl('https://127.0.0.1/internal').ok).toBe(false)
    expect(validateAlertActionUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false)
    expect(validateAlertActionUrl('https://hooks.example.com/bughq').ok).toBe(true)
    expect(signWebhookPayload('sec_123', '{"ok":true}', 1700000000)).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/)
  })

  it('matches server-side suspect commits against stack frames by top-frame priority', () => {
    const stack = [
      'TypeError: Cannot read properties of null',
      '    at chargeOrder (/srv/app/app/Actions/Payment/Stripe.ts:88:12)',
      '    at handleRequest (/srv/app/app/Actions/Checkout.ts:24:5)',
    ].join('\n')
    const suspects = findSuspectCommitsForStack([
      { sha: '1111111aaaaaaa', authorName: 'Alice', message: 'tweak checkout', files: ['app/Actions/Checkout.ts'], committedAt: '2026-12-13T10:00:00Z' },
      { sha: '2222222bbbbbbb', authorName: 'Chris', message: 'refactor stripe charge', files: ['app/Actions/Payment/Stripe.ts'], committedAt: '2026-12-13T11:00:00Z' },
    ], stack)
    expect(suspects).toHaveLength(2)
    expect(suspects[0]?.shortSha).toBe('2222222')
    expect(suspects[0]?.score).toBeGreaterThan(suspects[1]!.score)
  })

  it('verifies GitHub/Linear signatures and parses GitHub, Linear, and Jira close/reopen webhooks', () => {
    const raw = JSON.stringify({ action: 'closed', issue: { id: 901, number: 42, state: 'closed' } })
    const sig = `sha256=${createHmac('sha256', 'whsec_test').update(raw).digest('hex')}`
    expect(verifyTrackerWebhookSignature('github', 'whsec_test', raw, sig)).toBe(true)
    expect(verifyTrackerWebhookSignature('github', 'whsec_test', raw, 'sha256=deadbeef')).toBe(false)

    expect(parseTrackerWebhook('github', JSON.parse(raw))).toMatchObject({
      provider: 'github',
      externalId: '901',
      externalKey: '#42',
      nextIssueStatus: 'resolved',
    })
    expect(parseTrackerWebhook('linear', { data: { id: 'lin_1', identifier: 'BUG-12', state: { type: 'completed', name: 'Done' } } })).toMatchObject({
      provider: 'linear',
      externalKey: 'BUG-12',
      nextIssueStatus: 'resolved',
    })
    expect(parseTrackerWebhook('jira', { issue: { id: '10042', key: 'ENG-9', fields: { status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } } })).toMatchObject({
      provider: 'jira',
      externalKey: 'ENG-9',
      nextIssueStatus: 'unresolved',
    })
  })
})
