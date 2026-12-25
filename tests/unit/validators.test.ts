import { describe, expect, test } from 'bun:test'
import { defineValidator } from '@stacksjs/validation'
import { validateActionPayload } from '@stacksjs/router/action-validation'
import ForgotPasswordAction from '../../app/Actions/Auth/ForgotPasswordAction'
import { isIssuePriority, isOwnershipMatcher } from '../../app/Errors/workflow'
import { isTrackerProvider } from '../../app/Integrations/trackers'
import { checkInput } from '../../app/Support/action-input'

// These run through the same resolver the router uses, so they prove the
// app/Validators files are found by name, not only that their functions work.
async function check(validations: Record<string, unknown>, data: Record<string, unknown>) {
  return validateActionPayload(data, validations as never)
}

// Values a JSON body can carry, for checking each validator agrees with the
// helper it wraps on every one of them.
const SAMPLES: unknown[] = ['low', 'critical', 'High', ' low', 'github', 'Jira', 'path', 'module', 'url ', '', null, 0, 1, true, ['low'], { v: 'low' }]

describe('ContactEmail', () => {
  test('trims and lowercases a valid address', async () => {
    const result = await check({ email: 'ContactEmail' }, { email: '  Ada@Example.COM ' })
    expect(result.valid).toBe(true)
    expect(result.validated.email).toBe('ada@example.com')
  })

  test('refuses malformed, blank, non-string and omitted addresses', async () => {
    for (const data of [{ email: 'nope' }, { email: 'a@b' }, { email: '' }, { email: 42 }, { email: ['a@example.com'] }, {}]) {
      const result = await check({ email: 'ContactEmail' }, data)
      expect(result.valid).toBe(false)
      expect(result.errors.email).toEqual(['Enter a valid email address.'])
    }
  })
})

describe('IssuePriority', () => {
  test('accepts each priority exactly as sent', async () => {
    for (const priority of ['low', 'medium', 'high', 'critical']) {
      const result = await check({ priority: 'IssuePriority' }, { priority })
      expect(result.valid).toBe(true)
      expect(result.validated.priority).toBe(priority)
    }
  })

  test('refuses with the message the API has always sent, null and omitted included', async () => {
    for (const data of [{ priority: 'High' }, { priority: null }, { priority: '' }, {}]) {
      const result = await check({ priority: 'IssuePriority' }, data)
      expect(result.errors.priority).toEqual(['invalid priority (low, medium, high, critical)'])
    }
  })

  test('agrees with isIssuePriority on every sample', async () => {
    for (const priority of SAMPLES)
      expect((await check({ priority: 'IssuePriority' }, { priority })).valid).toBe(isIssuePriority(priority))
  })
})

describe('TrackerProvider', () => {
  test('agrees with isTrackerProvider on every sample, with the API message', async () => {
    for (const provider of SAMPLES) {
      const result = await check({ provider: 'TrackerProvider' }, { provider })
      expect(result.valid).toBe(isTrackerProvider(provider))
      if (!result.valid)
        expect(result.errors.provider).toEqual(['provider must be github, linear, or jira'])
    }
  })

  test('refuses an omitted provider', async () => {
    expect((await check({ provider: 'TrackerProvider' }, {})).valid).toBe(false)
  })
})

describe('OwnershipMatcher', () => {
  test('agrees with the old String() then set check on every sample', async () => {
    for (const matcher of SAMPLES) {
      const result = await check({ m: 'OwnershipMatcher' }, { m: matcher })
      expect(result.valid).toBe(isOwnershipMatcher(String(matcher ?? '')))
      if (result.valid)
        expect(result.validated.m).toBe(String(matcher))
      else
        expect(result.errors.m).toEqual(['invalid matcher_type'])
    }
  })

  test('a number that names nothing is refused, not coerced into a match', async () => {
    expect((await check({ m: 'OwnershipMatcher' }, { m: 1 })).valid).toBe(false)
  })
})

describe('checkInput', () => {
  test('returns the transformed values when everything passes', async () => {
    const result = await checkInput<{ email: string, matcher_type: string }>({ email: ' A@B.co ', matcher_type: 'tag' }, { email: 'ContactEmail', matcher_type: 'OwnershipMatcher' })
    expect(result).toEqual({ ok: true, value: { email: 'a@b.co', matcher_type: 'tag' } })
  })

  test('reports the first failing field in the order the action lists them', async () => {
    const result = await checkInput({ priority: 'urgent', provider: 'trello' }, { priority: 'IssuePriority', provider: 'TrackerProvider' })
    expect(result).toEqual({ ok: false, field: 'priority', message: 'invalid priority (low, medium, high, critical)' })
  })

  test('a validator that throws propagates, so the router answers 500 rather than 400', async () => {
    const broken = defineValidator({ name: 'Broken', validate: () => { throw new Error('database unavailable') } })
    await expect(checkInput({ x: 'y' }, { x: { validator: broken } } as never)).rejects.toThrow('database unavailable')
  })
})

describe('ForgotPasswordAction', () => {
  test('a malformed address gets the same answer as any other, with no reset sent', async () => {
    for (const email of [undefined, '', 'nope', 42, ['a@example.com']]) {
      const response = await ForgotPasswordAction.handle({ jsonBody: { email } } as never) as Response
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ success: true, message: 'If an account exists for that email, a reset link is on its way.' })
    }
  })
})
