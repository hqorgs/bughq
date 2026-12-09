// Signup spam reached this app: names like "Rekor 70.000 TL bonus!
// https://bit.ly/..." registered against victims' addresses, so the welcome
// email delivered the link. These pin the three layers that stop it.
import { describe, expect, it } from 'bun:test'
import { checkSubmissionSpam, nameContainsLink } from '@stacksjs/forms/spam'
import { createHoneypot } from '../../resources/functions/honeypot'

const spamNames = [
  '💰Rekor 70.000 TL bonus! Ucretsiz hesabini ac ve parayi aninda katla! https://bit.ly/4gqgm1l 💰',
  'Free bonus at www.example-casino.ru',
  'claim example.ru/bonus',
]
const realNames = ['Ada Lovelace', 'J.R.R. Tolkien', 'Mary-Jane O\'Neil', 'Zoë Saldaña', 'Glenn Michael Torregosa']

describe('signup spam', () => {
  it('spots a link in a name and leaves real names alone', () => {
    for (const name of spamNames) expect(nameContainsLink(name)).toBe(true)
    for (const name of realNames) expect(nameContainsLink(name)).toBe(false)
  })

  it('reports the trap value and the time the form was open', () => {
    let now = 1_000
    const honeypot = createHoneypot(() => now)
    now = 7_500
    expect(honeypot.fields()).toEqual({ _hp: '', _renderedMs: 6_500 })
    honeypot.set('http://spam.example')
    expect(honeypot.fields()._hp).toBe('http://spam.example')
  })

  it('guards POST /register and registers the middleware alias', async () => {
    expect(await Bun.file('routes/auth.ts').text()).toContain("route.post('/register', 'Actions/Auth/RegisterAction').middleware('honeypot:strict')")
    expect(await Bun.file('app/Middleware.ts').text()).toContain("'honeypot': 'Honeypot'")
  })

  // POST /register is the framework's RegisterAction. The honeypot middleware
  // in front of it refuses a link in the name, so the action never runs: no
  // account is written and no welcome email goes out.
  it('refuses a link in the name ahead of the framework\'s RegisterAction', async () => {
    expect(await Bun.file('app/Actions/Auth/RegisterAction.ts').exists()).toBe(false)
    const fields = { honeypot: '', renderedAtMs: 6_500 }
    for (const name of spamNames)
      expect(checkSubmissionSpam({ ...fields, names: [name] }, { requireFields: true })).toBe('link_in_name')
    for (const name of realNames)
      expect(checkSubmissionSpam({ ...fields, names: [name] }, { requireFields: true })).toBeNull()
    // Strict: a post without the page's fields did not come from the page.
    expect(checkSubmissionSpam({ names: ['Ada Lovelace'] }, { requireFields: true })).toBe('missing_fields')
  })

  it('sends the trap and timing fields from the signup page', async () => {
    const page = await Bun.file('resources/views/register.stx').text()
    expect(page).toContain("import { createHoneypot } from '../functions/honeypot'")
    expect(page).toContain('...honeypot.fields()')
    expect(page).toContain('@input="honeypot.set($event.target.value)"')
  })
})
