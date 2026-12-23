import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { authReturnPath, signInPath } from '../../resources/functions/return-path'

const view = (p: string) => readFileSync(join(import.meta.dir, '../../resources/views', p), 'utf8')

describe('where sign-in sends someone back to', () => {
  test('this app\'s signed-in pages and the CLI connect page', () => {
    for (const p of ['/dashboard', '/dashboard?project=7', '/settings', '/account', '/projects', '/projects/new', '/issue/abc123'])
      expect(authReturnPath(p)).toBe(p)
    expect(authReturnPath('/cli/connect?code=abcdefghijklmnop')).toBe('/cli/connect?code=abcdefghijklmnop')
  })

  test('nothing else the address bar names', () => {
    for (const p of ['https://evil.example', '//evil.example', '/\\evil.example', '/pricing', '/login', 'dashboard', '', null, undefined, ['//x']])
      expect(authReturnPath(p)).toBe('')
  })

  test('a guest is sent to sign-in carrying the page, when it is one of ours', () => {
    expect(signInPath('/settings')).toBe('/login?next=%2Fsettings')
    expect(signInPath('/pricing')).toBe('/login')
  })
})

describe('the pages answer with a server redirect', () => {
  test('guest pages send a signed-in visitor on', () => {
    for (const p of ['login.stx', 'register.stx', 'forgot-password.stx'])
      expect({ p, redirects: /pageViewer\([\s\S]*?setResponseStatus\(302\)/.test(view(p)) }).toEqual({ p, redirects: true })
  })

  test('signed-in pages send a guest to sign-in', () => {
    for (const p of ['dashboard.stx', 'account.stx', 'settings.stx', 'projects/index.stx', 'projects/new.stx', 'issue/[id].stx'])
      expect({ p, redirects: /signInPath\(pagePath\(/.test(view(p)) && view(p).includes('setResponseStatus(302)') }).toEqual({ p, redirects: true })
  })
})
