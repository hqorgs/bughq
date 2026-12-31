import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'bun:test'
import theme from '../../config/css'
import { HOME_CSS } from '../../resources/data/home-css'
import { INTERACTION_CSS, INTERACTION_SHORTCUTS } from '../../resources/data/interaction-css'

/**
 * The interaction contract: how links and controls move between rest, hover,
 * press and focus. scripts/validate-interactions.ts measures the built pages
 * in Chrome; this pins the rules that make those measurements pass.
 */
const flat = (css: string) => css.replace(/\s+/g, ' ')
const sheet = flat(readFileSync(new URL('../../config/css.ts', import.meta.url), 'utf8'))
const home = flat(HOME_CSS)
const preflights = ((theme as { preflights?: { getCSS: () => string }[] }).preflights ?? []).map(entry => entry.getCSS())
const shortcuts = (theme as { shortcuts?: Record<string, string> }).shortcuts ?? {}
const ND = ':not(:disabled, [aria-disabled="true"])'

describe('the interaction baseline', () => {
  it('is registered right after the palette, ahead of every sheet that refines it', () => {
    expect(preflights.indexOf(INTERACTION_CSS)).toBe(2)
    expect(preflights.indexOf(HOME_CSS)).toBeGreaterThan(2)
  })

  it('declares one 150ms ease-in-out token and eases paint, never layout', () => {
    const css = flat(INTERACTION_CSS)
    expect(css).toContain('html { --t-interactive: 150ms ease-in-out; }')
    expect(css).toContain('transition-duration: 150ms; transition-timing-function: ease-in-out;')
    expect(css).not.toMatch(/transition-property:[^;]*\b(width|height)\b/)
  })

  it('ships the link shortcuts', () => {
    for (const name of Object.keys(INTERACTION_SHORTCUTS))
      expect(shortcuts[name]).toBe(INTERACTION_SHORTCUTS[name as keyof typeof INTERACTION_SHORTCUTS])
  })
})

describe('the marketing buttons, brand and footer', () => {
  it('buttons ease on the token, ghosts fill and cast a shadow, never while disabled', () => {
    expect(sheet).toContain('transition: color var(--t-interactive), background-color var(--t-interactive), border-color var(--t-interactive), box-shadow var(--t-interactive), filter var(--t-interactive), translate var(--t-interactive), scale var(--t-interactive); } .btn.sm')
    expect(sheet).toContain(`.btn.ghost:hover${ND} { border-color: var(--accent-line); background: color-mix(in srgb, var(--text) 5%, transparent);`)
  })

  it('buttons lift and press only when motion is welcome', () => {
    expect(sheet).toContain(`@media (prefers-reduced-motion: no-preference) { .btn:hover${ND} { translate: 0 -1px; } .btn:active${ND} { translate: 0 0; scale: 0.985; } }`)
    expect(sheet).not.toContain('.btn:active { transform: translateY(1px); }')
  })

  it('the brand fades and the footer links ink inside the marketing scope', () => {
    expect(sheet).toContain('.brand:hover { opacity: 0.85; }')
    expect(sheet).toContain('.footer-col a { color: var(--text-2); } .footer-col a:hover { color: var(--text); }')
    expect(sheet).toContain('.site-footer-stacks:hover { color: var(--accent); }')
  })
})

describe('the button shortcuts', () => {
  const motion = 'motion-safe:not-disabled:hover:[translate:0_-1px] motion-safe:not-disabled:active:[translate:0_0] motion-safe:not-disabled:active:[scale:0.985]'

  it('solid buttons deepen and glow, ghosts and OAuth buttons fill and shadow', () => {
    expect(shortcuts['btn-solid']).toContain('not-disabled:hover:!bg-[color-mix(in_srgb,var(--accent)_88%,#000)]')
    expect(shortcuts['btn-solid']).toContain('not-disabled:hover:!shadow-[0_8px_22px_-10px_color-mix(in_srgb,var(--accent)_70%,transparent)]')
    expect(shortcuts['btn-ghost']).toContain('not-disabled:hover:bg-[color-mix(in_srgb,var(--text)_5%,transparent)]')
    expect(shortcuts['oauth-btn']).toContain('hover:bg-[color-mix(in_srgb,var(--text)_4%,var(--panel))]')
  })

  it('all three lift and press with motion allowed instead of a fixed 1px drop', () => {
    for (const name of ['btn-solid', 'btn-ghost', 'oauth-btn']) {
      expect(shortcuts[name]).toContain(motion)
      expect(shortcuts[name]).not.toContain('active:translate-y-px')
    }
  })
})

describe('the homepage controls', () => {
  it('pills lift, press and nudge their disc, only with motion allowed', () => {
    const block = home.slice(home.indexOf('Rex interaction'))
    expect(block).toContain('@media (prefers-reduced-motion: no-preference)')
    expect(block).toContain('.cta-pill:hover { translate: 0 -1px; }')
    expect(block).toContain('.cta-pill:hover .cta-pill-disc { translate: 2px 0; }')
  })

  it('FAQ rows and workflow steps warm, and reduced motion keeps the fade', () => {
    expect(home).toContain('.faq-stack summary:hover, .faq-stack summary:hover i { color: var(--home-accent); }')
    expect(home).toContain('.wf-label:hover { color: var(--bento-ink); }')
    const reduce = home.slice(home.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduce).toContain('.faq-stack summary i { transition: color var(--t-interactive, 150ms ease-in-out); }')
  })
})

describe('the signed-in app controls', () => {
  const view = (path: string) => readFileSync(new URL(`../../resources/${path}`, import.meta.url), 'utf8')

  it('the app switcher and account pill fill on hover instead of only tinting their border', () => {
    expect(sheet).toContain('.account-pill:hover { border-color: var(--accent); background: var(--panel-2); }')
    expect(sheet).toContain('.proj-menu[open] > .proj-trigger { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); background: var(--panel-2); }')
    expect(sheet).toContain('.proj-opt:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }')
  })

  it('the footer brand fades outside the marketing scope too', () => {
    expect(sheet).toContain('.site-footer-brand:hover { opacity: 0.85; } .site-footer-stacks {')
  })

  it('the Slack and Discord picker eases on the token and says which one is picked', () => {
    expect(sheet).toContain('.seg { border: 1px solid var(--border); border-radius: 10px; color: var(--text-2); background: var(--panel); transition: color var(--t-interactive)')
    expect(sheet).toContain('.seg:not([data-sel="1"]):hover { color: var(--text); background: var(--panel-2); }')
    expect(view('views/settings.stx')).toContain(':aria-pressed="chType() === \'slack\' ? \'true\' : \'false\'"')
  })

  it('the date presets and editor toggles mark the chosen one, and the others answer hover', () => {
    expect(view('components/DateRangePicker.stx').match(/:aria-current="pickIsActive\(/g)?.length).toBe(9)
    const issue = view('views/issue/[id].stx')
    expect(issue.match(/'text-subtle hover:text-\[var\(--text\)\] hover:bg-\[var\(--panel-2\)\]'" :aria-pressed="preferredEditor\(\)/g)?.length).toBe(4)
  })

  it('the shared issue components get the dark class their dark: utilities are scoped to', () => {
    expect(readFileSync(new URL('../../config/ui.ts', import.meta.url), 'utf8')).toContain('darkClass: \'dark\',')
    expect(view('components/BugAiAssist.stx').match(/hover:bg-zinc-100 dark:hover:bg-zinc-800/g)?.length).toBe(4)
  })

  it('the bare wordmarks on New app and CLI connect fade, and the connect ghost button is styled', () => {
    expect(view('views/projects/new.stx')).toContain('class="text-2xl link-fade wordmark"')
    const connect = view('views/cli/connect.stx')
    expect(connect).toContain('text-2xl link-fade wordmark')
    expect(connect).not.toContain('btn ghost')
  })
})
