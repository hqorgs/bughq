import { expect, spyOn, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { db } from '@stacksjs/database'
import * as access from '../../app/Support/access'
import { processDirectives } from '../../node_modules/@stacksjs/stx/dist/process.js'

const path = resolve(import.meta.dir, '../../resources/views/issue/[id].stx')
const library = resolve('node_modules/@stacksjs/components/src/ui')
// Use the full server script and its real path so stx has to resolve every import.
const source = readFileSync(path, 'utf8')

async function render(token: string, issueId = 'i1'): Promise<string> {
  const html = await processDirectives(source, {
    __importedComponents: new Map([['button', resolve(library, 'button/Button.stx')]]),
    requestContext: {
      cookie: (name: string) => name === 'auth-token' ? token : '',
      url: () => `https://bughq.test/issue/${issueId}`,
    },
  }, path, {
    buildMode: 'serve',
    componentsDir: resolve('resources/components'),
    partialsDir: resolve('resources/partials'),
  }, new Set())
  expect(html.includes('fixture-session')).toBe(false)
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

test('issue detail distinguishes visible and inaccessible issues, expired cookies and guests', async () => {
  const session = spyOn(access, 'sessionUser').mockImplementation(async token =>
    token === 'fixture-session' ? { id: 1, email: 'owner@example.test' } : null)
  const query = spyOn(db, 'unsafe').mockImplementation(async (sql: string, params?: unknown[]) => {
    if (sql.includes('SELECT i.* FROM issues') && params?.[0] === 'i1' && params[1] === 1)
      return [{ id: 'i1', project_id: 'p1', title: 'Fixture issue', error_type: 'FixtureError', status: 'unresolved', count: 3 }]
    if (sql.includes('SELECT * FROM error_events')) {
      return [{
        id: 'e1',
        message: 'Fixture event',
        stack: 'Traceback (most recent call last):\n  File "orders.py", line 42, in checkout\nValueError: bad order',
        metadata: JSON.stringify({ extra: { order: 5 } }),
      }]
    }
    return []
  })
  try {
    const detail = await render('fixture-session')
    expect(detail).toContain('FixtureError')
    expect(detail).toContain('Fixture event')
    expect(detail).toContain('orders.py')
    expect(detail).toContain('checkout')
    expect(detail).not.toContain('{{ lastSeenAgo }}')
    expect(detail).not.toContain('Your session expired')
    const hidden = await render('fixture-session', 'inaccessible')
    expect(hidden).toContain('The issue may have been removed')
    expect(hidden).not.toContain('Fixture event')
    query.mockRejectedValueOnce(new Error('Database unavailable'))
    const unavailable = await render('fixture-session')
    expect(unavailable).toContain('We could not load the issue right now')
    expect(unavailable).not.toContain('Your session expired')
    query.mockClear()
    expect(await render('expired')).toContain('Your session expired')
    expect(await render('')).toContain('The issue may have been removed')
    expect(query).not.toHaveBeenCalled()
  }
  finally {
    query.mockRestore()
    session.mockRestore()
  }
})
