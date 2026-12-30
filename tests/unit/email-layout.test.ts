/**
 * The HQ email lockup.
 *
 * Every email renders through the framework's EmailLayout. Since stacks 0.76.33
 * that layout draws the HQ lockup itself (the site-root email-mark.png in a
 * white tile, the name and the "HQ" chip), indents bullets 30px and honours an
 * interpolated accentBar, so the app no longer keeps its own copy. These tests
 * pin that a real render still carries all of it, so a framework release that
 * drops any of it fails here instead of in an inbox.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { template } from '@stacksjs/email'

const ROOT = join(import.meta.dir, '../..')
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')

async function render(name: string, variables: Record<string, string>): Promise<string> {
  const { html } = await template(name, { variables: { appName: 'BugHQ', appUrl: 'https://bughq.org', ...variables }, inline: true })
  return html
}

describe('the HQ lockup', () => {
  test('the app uses the framework layout, not a copy of it', () => {
    expect(existsSync(join(ROOT, 'resources/components/Email/EmailLayout.stx'))).toBe(false)
  })

  test('the mark is a 128px PNG, since mail clients do not render SVG', () => {
    const png = readFileSync(join(ROOT, 'public/email-mark.png'))
    expect([...png.subarray(1, 4)].map(b => String.fromCharCode(b)).join('')).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(128)
    expect(png.readUInt32BE(20)).toBe(128)
  })

  test('a framework email renders the mark, the name and the HQ chip', async () => {
    const html = await render('password-changed', { changedAt: 'now' })
    expect(html).toContain('src="https://bughq.org/email-mark.png"')
    expect(html).toMatch(/class="email-brand-name"[^>]*>Bug</)
    expect(html).toMatch(/class="email-brand-chip"[^>]*>HQ</)
    expect(html).not.toContain('width:9px;height:9px;border-radius:5px')
  })

  test('the bullets render and sit 30px in, past the 20px the templates set inline', async () => {
    const html = await render('password-changed', { changedAt: 'now' })
    expect(html).not.toContain('could not be resolved')
    // The inliner puts the !important rule on the element; it beats the
    // template's own `padding:0 0 0 20px` wherever it lands.
    expect(html).toMatch(/<ul class="email-list" style="[^"]*padding-left:30px !important/)
  })

  test('an interpolated accentBar draws the bar', async () => {
    const html = await render('notification', { level: 'error', title: 'Disk almost full', message: 'x' })
    expect(html).toMatch(/height:3px;[^"]*background-color:#/)
  })

  test('the app\'s own emails use the layout too, so they carry the lockup', async () => {
    for (const name of ['subscription-confirmation']) {
      const source = read(`resources/emails/${name}.stx`)
      expect({ name, layout: source.includes('<EmailLayout ') && !source.includes('<!DOCTYPE') }).toEqual({ name, layout: true })
      const html = await render(name, {})
      expect({ name, chip: /class="email-brand-chip"[^>]*>HQ</.test(html) }).toEqual({ name, chip: true })
      // An attribute that opens with an interpolation is not evaluated; the
      // digest's subject once arrived in inboxes as raw braces.
      expect({ name, raw: /&#123;|\{\{/.test(html) }).toEqual({ name, raw: false })
    }
  })

  test('a bare-host app URL still gives an absolute logo and link', async () => {
    // Several apps fall back to `stacks.localhost`-style URLs with no scheme.
    const html = await render('password-changed', { appUrl: 'bughq.org' })
    expect(html).toContain('src="https://bughq.org/email-mark.png"')
    expect(html).toContain('href="https://bughq.org" style="text-decoration:none')
  })

  test('a header that links deeper still loads the mark from the site root', async () => {
    const html = await render('password-changed', { appUrl: 'https://bughq.org/dashboard/keys?x=1', changedAt: 'now' })
    expect(html).toContain('src="https://bughq.org/email-mark.png"')
  })

  test('the chip turns dark with the rest of the card', async () => {
    const html = await render('password-changed', { changedAt: 'now' })
    expect(html).toContain('.email-brand-chip { background-color: #27272a !important;')
    expect(html).toContain('[data-ogsc] .email-brand-chip { background-color: #27272a !important;')
  })
})
