import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import theme from '../../config/css'
import { processDirectives } from '../../node_modules/@stacksjs/stx/dist/process.js'

const path = resolve(import.meta.dir, '../../resources/views/dashboard.stx')
const dashboard = readFileSync(path, 'utf8')
// Exercise the real controls without booting the authenticated page or database.
const start = dashboard.indexOf('<div class="row-actions"')
const toolbar = dashboard.slice(start, dashboard.indexOf('@empty', start)).trim().replace(/<\/div>$/, '')

describe('dashboard issue actions', () => {
  for (const [status, snoozed, actions] of [
    ['unresolved', false, ['Resolve', 'Ignore', 'Snooze']],
    ['resolved', false, ['Ignore', 'Reopen', 'Snooze']],
    ['ignored', false, ['Resolve', 'Reopen', 'Snooze']],
    ['unresolved', true, ['Resolve', 'Ignore', 'Wake now']],
  ] as const) {
    test(`renders applicable actions for ${snoozed ? 'snoozed' : status} issues`, async () => {
      const html = await processDirectives(toolbar, {
        issue: { id: 'iss_42', title: 'Example', status, snoozed_until: snoozed ? 'later' : null },
        snoozeLeft: (until: string | null) => until ? '4h left' : '',
      }, path, { cache: false }, new Set())
      const labels = Array.from(html.matchAll(/<button\b[^>]*aria-label="([^"]+)"/g), match => match[1])
      expect(labels).toEqual(['AI Fix: copy prompt', ...actions])
      expect(html).toContain("copyRowAiPrompt('iss_42')")
      if (snoozed) {
        expect(html).toContain("wake('iss_42')")
        expect(html).not.toContain('popovertarget=')
      }
      else {
        expect(html).toContain('popovertarget="snooze-iss_42"')
        expect(html).toContain('id="snooze-iss_42"')
        expect(html.match(/popovertargetaction="hide"/g)).toHaveLength(4)
        for (const duration of ['1h', '4h', '1d', '1w'])
          expect(html).toContain(`snooze('iss_42', '${duration}')`)
      }
    })
  }

  test('all six icons survive a build without a dashboard session', () => {
    const icons = Array.from(toolbar.matchAll(/class="(i-hugeicons-[\w-]+)"/g), match => match[1])
    expect(new Set(icons).size).toBe(6)
    for (const icon of icons)
      expect(theme.safelist).toContain(icon)
  })
})
