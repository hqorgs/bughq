import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import theme from '../../config/css'
// The installed STX package does not export these subpaths by bare specifier.
import { loadCssEngine } from '../../node_modules/@stacksjs/stx/dist/dev-server/ts-css.js'
import { mergeCssConfig } from '../../node_modules/@stacksjs/stx/dist/ts-css-config.js'

const ROOT = join(import.meta.dir, '../..')

/*
 * dashboard.stx's <style> block is config/css.ts pageCss() now
 * (stx-standards rule 3), so the rules below are generated rather than read out
 * of the view. That is the stronger assertion: a rule can sit in the config and
 * still not reach the page, and matching the source text never proved it did.
 */
async function dashboardCss(): Promise<string> {
  const engine = await loadCssEngine()
  if (!engine)
    throw new Error('The installed STX CSS engine is required')
  const merged = mergeCssConfig(engine.defaultConfig || engine.config, theme)
  const generator = new engine.CSSGenerator(merged.config)
  for (const className of engine.extractClasses(dashboard))
    generator.generate(className)
  return generator.toCSS(merged.includePreflight, merged.minify)
}
const dashboard = readFileSync(join(ROOT, 'resources/views/dashboard.stx'), 'utf8')
const settings = readFileSync(join(ROOT, 'resources/views/settings.stx'), 'utf8')
const marketing = ((theme as { preflights?: { getCSS: () => string }[] }).preflights ?? [])
  .map(entry => entry.getCSS())
  .find(css => css.includes('content="marketing"')) ?? ''

describe('mobile layout contracts', () => {
  test('dashboard gives its toolbar and issue rows mobile layout hooks', () => {
    expect(dashboard).toContain('dashboard-appbar')
    expect(dashboard).toContain('dashboard-project-switcher')
    expect(dashboard).toContain('dashboard-stats')
    expect(dashboard).not.toContain('issue-rail')
    expect(dashboard).toContain('levelLabel(issue.level)')
    expect(dashboard).toContain('event-count')
  })

  test('dashboard switches to contained grids and touch-sized triage controls', async () => {
    const css = await dashboardCss()
    expect(css).toMatch(/@media\s*\(max-width:\s*639px\)/)
    expect(css).toMatch(/grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)\s+auto/)
    expect(css).toMatch(/\.row-wrap\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/)
    expect(css).toMatch(/\.row-actions\s*\{\s*grid-column:\s*2;\s*grid-row:\s*2/)
    // 44px is the touch target, and it only applies inside the phone query.
    expect(css).toMatch(/\.act\s*\{\s*width:\s*44px;\s*height:\s*44px;?\s*\}/)
  })

  test('the two rules that had to stay unlayered still win', async () => {
    /*
     * Moving the block into a preflight puts it in @layer cw-base, and an
     * unlayered rule beats a layered one at any specificity. Two rules had a
     * competitor on the same element and would have silently stopped applying:
     *
     *   .tag-snoozed  lost `color` to the `tag` shortcut (var(--text-3))
     *   select.panel:hover  lost `border-color` to the `panel` shortcut
     *
     * The first is a shortcut with a bang; the second was the project select,
     * since replaced by the .proj-menu popover with its own named rule. Neither failure would have shown up as anything but a
     * slightly wrong colour, so they are asserted by effect.
     */
    const css = await dashboardCss()
    expect(css).toContain('.tag-snoozed')
    expect(css).toMatch(/\.tag-snoozed\s*\{[^}]*color:\s*var\(--text-2\)\s*!important/)
    // The project select those lines covered is now a details popover
    // (.proj-menu); its hover border is a named rule, asserted the same way.
    expect(dashboard).toContain('proj-menu')
    expect(css).toMatch(/\.proj-trigger:hover[^{]*\{[^}]*border-color:\s*color-mix\(in srgb,\s*var\(--accent\) 45%,\s*var\(--border\)\)/)
  })

  test('settings tabs scroll inside their own strip', async () => {
    // settings.stx's <style> block is pageCss() now as well, so this reads the
    // generated sheet for the same reason the dashboard assertions above do.
    const css = await dashboardCss()
    expect(css).toMatch(/\.tabnav\s*\{\s*max-width:\s*100%;\s*overflow-x:\s*auto/)
    expect(css).toMatch(/\.tabnav a\s*\{\s*flex:\s*none/)
    // The smooth scrolling that goes with it is scoped to the pages carrying
    // the nav, rather than applied to every page in the app.
    expect(css).toMatch(/html:has\(\.tabnav\)\s*\{\s*scroll-behavior:\s*smooth;?\s*\}/)
    expect(settings).toContain('tabnav')
  })

  test('marketing menu is bounded by the visible mobile viewport', () => {
    expect(marketing).toContain('max-height: calc(100dvh - 92px); overflow-y: auto;')
    expect(marketing).toContain('overscroll-behavior: contain;')
    expect(marketing).toContain('body:has(.nav-menu[open]) { overflow: hidden; }')
  })
})
