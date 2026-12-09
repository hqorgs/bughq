/**
 * Who a request is signed in as is read from one cookie, under one name.
 *
 * The framework's sign-in writes the session cookie under `authCookieName()`
 * (config.auth.cookie.name). app/Support/access.ts reads it back with the
 * framework's own `authCookieToken`, and the route files ask access.ts, so a
 * renamed cookie cannot leave a reader behind still looking for `auth-token`.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { authCookieName } from '@stacksjs/auth/cookie'
import { bearerFrom } from '../../app/Support/access'

const ROOT = new URL('../..', import.meta.url).pathname
const TOKEN = 'ab'.repeat(40)

function request(headers: Record<string, string>): Request {
  return new Request('http://bughq.test/', { headers })
}

function sources(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(ROOT, dir))) {
    const path = join(ROOT, dir, entry)
    if (statSync(path).isDirectory())
      out.push(...sources(relative(ROOT, path)))
    else if (/\.(?:ts|stx)$/.test(entry))
      out.push(relative(ROOT, path))
  }
  return out
}

describe('the session cookie', () => {
  test('is named by config/auth.ts', () => {
    expect(authCookieName()).toBe('auth-token')
  })

  test('is read under that name, and no other', () => {
    expect(bearerFrom(request({ cookie: `theme=dark; ${authCookieName()}=${TOKEN}` }))).toBe(TOKEN)
    expect(bearerFrom(request({ cookie: `stacks_auth=${TOKEN}` }))).toBe('')
    expect(bearerFrom(request({}))).toBe('')
  })

  test('gives way to a bearer header', () => {
    expect(bearerFrom(request({ authorization: 'Bearer header-token', cookie: `auth-token=${TOKEN}` }))).toBe('header-token')
  })

  test('is not parsed by hand anywhere in the app', () => {
    const offenders = [...sources('app'), ...sources('routes')]
      .filter(file => /auth-token=\(/.test(readFileSync(join(ROOT, file), 'utf8')))
    expect(offenders).toEqual([])
  })
})
