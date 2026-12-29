/**
 * The Rex-style homepage: server-side highlighting, the scene's timing data,
 * and the CSS contract index.stx relies on.
 *
 * The homepage ships no script of its own. Tabs, the workflow accordion and
 * Play/Pause are radios and a checkbox that resources/data/home-css.ts drives
 * with `:checked` sibling selectors, so an id that drifts between the data,
 * the markup and the stylesheet breaks a control silently. These tests pin
 * that contract, the line budgets that keep the panes from clipping, the
 * copy the release gates look for, and the no-dash rule.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import theme from '../../config/css'
import { loadCssEngine } from '../../node_modules/@stacksjs/stx/dist/dev-server/ts-css.js'
import { mergeCssConfig } from '../../node_modules/@stacksjs/stx/dist/ts-css-config.js'
import { escapeHtml, highlightCli, highlightDiff, highlightEnv, highlightEvent, highlightPhp, highlightTs, visibleText } from '../../resources/data/highlight'
import {
  BEATS,
  breadcrumbs,
  codeFrame,
  faqs,
  frameFn,
  frameLoc,
  heroEvents,
  heroSnippet,
  integrationTabs,
  issueCount,
  issueStatus,
  LEFT_BUDGET,
  phoneAlert,
  phoneIssues,
  pillars,
  RIGHT_BUDGET,
  statusTone,
  streamStats,
  timed,
  typingDuration,
  workflowSteps,
} from '../../resources/data/home'
import { HOME_STEP_IDS, HOME_TAB_IDS } from '../../resources/data/home-css'

const ROOT = join(import.meta.dir, '../..')
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')
const INDEX = read('resources/views/index.stx')
const PAGE = INDEX.slice(INDEX.indexOf('@section(\'content\')'), INDEX.indexOf('@endsection'))
const CSS = ((theme as { preflights?: { getCSS: () => string }[] }).preflights ?? []).map(p => p.getCSS()).join('\n')
const HOME_START = CSS.indexOf('.home-bento {')
const DASHES = /[\u2013\u2014]/

async function generate(markup: string): Promise<string> {
  const engine = await loadCssEngine()
  if (!engine?.extractClasses)
    throw new Error('The installed STX CSS engine is required')
  const merged = mergeCssConfig(engine.defaultConfig || engine.config, theme)
  const generator = new engine.CSSGenerator(merged.config)
  for (const name of [...engine.extractClasses(markup)])
    generator.generate(name)
  return generator.toCSS(false, false)
}

describe('server-side highlighting', () => {
  test('escapes markup before it is wrapped', () => {
    // Quotes stay literal on purpose: the output only ever lands in element
    // content, and the string tokenizers match on the quote characters.
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href="x"&gt;&amp;&lt;/a&gt;')
    expect(highlightCli('echo "<script>"')).not.toContain('<script>')
    expect(highlightTs('const a = "<b>"')).not.toContain('<b>')
    expect(highlightPhp('$a = \'<b>\';')).not.toContain('<b>')
    expect(highlightEnv('KEY=<b>')).not.toContain('<b>')
  })

  test('the visible text survives highlighting unchanged', () => {
    for (const line of ['import { captureException } from \'@bughq/stacks\'', '  captureException(error, { job: \'checkout\' })', 'const total = (cart?.total ?? 0) * rate'])
      expect(visibleText(highlightTs(line))).toBe(line)
    for (const line of ['catch (Throwable $e) {', '    BugHQ::setTag(\'order\', $order->id);'])
      expect(visibleText(highlightPhp(line))).toBe(line)
    expect(visibleText(highlightEnv('BUGHQ_RELEASE=checkout@2.14.0'))).toBe('BUGHQ_RELEASE=checkout@2.14.0')
    const cli = 'gzip -c dist/assets/app.js.map | curl -X POST --data-binary @-'
    expect(visibleText(highlightCli(cli))).toBe(cli)
    expect(visibleText(highlightCli(heroSnippet))).toBe(heroSnippet)
  })

  test('tokens get their classes', () => {
    expect(highlightTs('import { a } from \'b\'')).toContain('<span class="tok-cmd">import</span>')
    expect(highlightTs('throw error')).toContain('<span class="tok-cmd">throw</span>')
    expect(highlightTs('// note')).toContain('tok-com')
    const php = highlightPhp('BugHQ::captureException($e);')
    expect(php).toContain('<span class="tok-prop">$e</span>')
    expect(php).toContain('<span class="tok-flag">BugHQ</span>')
    const cli = highlightCli('buddy hq:connect bughq --dry-run')
    expect(cli).toContain('<span class="tok-cmd">buddy</span>')
    expect(cli).toContain('<span class="tok-flag">--dry-run</span>')
  })

  test('a diff line keeps its sign apart from the code', () => {
    expect(highlightDiff('+', 'a')).toContain('diff-sign--add')
    expect(highlightDiff('-', 'a')).toContain('diff-sign--del')
    expect(visibleText(highlightDiff('+', 'cart?.total'))).toBe('+cart?.total')
  })

  test('an event row carries its tone on the badge', () => {
    const html = highlightEvent({ verb: 'ERROR', target: 'TypeError, browser', result: 'new', time: 'Chrome', tone: 'error' })
    expect(html).toContain('evt-badge--error')
    expect(visibleText(html)).toBe('ERRORTypeError, browsernewChrome')
  })
})

describe('scene timing', () => {
  test('typing time scales with length and stays within bounds', () => {
    expect(typingDuration(1)).toBe(260)
    expect(typingDuration(200)).toBe(900)
    const line = timed('hello', 120)
    expect(line.chars).toBe(5)
    expect(line.style).toBe(`--delay:120ms;--chars:5;--dur:${typingDuration(5)}ms`)
  })

  test('the story runs in order: upload, deploy, error, map, alert, fix, release', () => {
    const order = [BEATS.upload, BEATS.deploy, BEATS.error, BEATS.api, BEATS.mapped, BEATS.alert, BEATS.fix, BEATS.release, BEATS.quiet]
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    const delays = heroEvents.map(line => line.delayMs)
    expect([...delays].sort((a, b) => a - b)).toEqual(delays)
  })

  test('the frame is minified until the source map lands, then names the .stx line', () => {
    expect(frameLoc[0].label).toMatch(/^app\.js:\d+:\d+$/)
    expect(frameLoc.at(-1)).toMatchObject({ label: 'checkout.stx:42', inMs: BEATS.mapped, final: true })
    expect(frameFn.at(-1)?.inMs).toBe(BEATS.mapped)
    expect(heroEvents.find(line => line.text.startsWith('MAP'))?.delayMs).toBe(BEATS.mapped)
  })

  test('the issue resolves on the release that ships the fix, and stays resolved', () => {
    // A late event from the old release must not reopen it (shouldReopenForRelease).
    expect(issueStatus.at(-1)).toMatchObject({ label: 'Resolved in 2.14.1', inMs: BEATS.release, tone: 'ok', final: true })
    expect(heroEvents.at(-1)?.text).toBe('EVENT late 2.14.0 tab kept')
    expect(codeFrame.find(line => line.kind.includes('--add'))?.delayMs).toBe(BEATS.fix)
    expect(phoneIssues[0].status.at(-1)).toMatchObject({ label: 'Resolved', tone: 'ok' })
  })

  test('the open-issue count follows the two errors and the one fix', () => {
    const open = streamStats.find(stat => stat.label === 'Open issues')!.states
    expect(open.map(state => [state.label, state.inMs])).toEqual([['0', 0], ['1', BEATS.error], ['2', BEATS.api], ['1', BEATS.release]])
    expect(phoneIssues.filter(issue => issue.status.at(-1)?.label === 'New')).toHaveLength(1)
  })

  test('the phone alert lands on the alert beat, after the issue exists', () => {
    expect(phoneAlert[0].delayMs).toBe(BEATS.alert)
    expect(heroEvents.find(line => line.text.startsWith('ALERT'))?.delayMs).toBe(BEATS.alert)
    expect(issueCount[0].inMs).toBe(BEATS.error)
    expect(issueCount.filter(state => state.final)).toHaveLength(1)
  })

  test('a status badge is coloured by what it says', () => {
    expect(statusTone('Resolved in 2.14.1')).toBe('ok')
    expect(statusTone('Ignored')).toBe('muted')
    expect(statusTone('New')).toBe('error')
    expect(statusTone('Unresolved')).toBe('error')
  })

  test('left-pane lines fit 44 characters and right-pane lines fit 28', () => {
    const left = [...heroEvents, ...workflowSteps.flatMap(step => step.output)]
    const right = [...breadcrumbs, ...codeFrame, ...phoneAlert, ...phoneIssues.map(issue => ({ text: issue.title }))]
    for (const line of left) expect({ line: line.text, over: line.text.length > LEFT_BUDGET }).toEqual({ line: line.text, over: false })
    for (const line of right) expect({ line: line.text, over: line.text.length > RIGHT_BUDGET }).toEqual({ line: line.text, over: false })
  })
})

describe('the CSS-only controls', () => {
  test('integration tabs match the ids the stylesheet styles', () => {
    expect(integrationTabs.map(tab => tab.id)).toEqual([...HOME_TAB_IDS])
    for (const id of HOME_TAB_IDS)
      expect(CSS).toContain(`#it-${id}:checked ~ .tabs-ui .tab-panel[data-tab="${id}"]`)
  })

  test('workflow steps match the ids the stylesheet styles', () => {
    expect(workflowSteps.map(step => step.id)).toEqual([...HOME_STEP_IDS])
    expect(workflowSteps.map(step => step.num)).toEqual(['01', '02', '03', '04', '05', '06'])
    for (const id of HOME_STEP_IDS)
      expect(CSS).toContain(`#wf-${id}:checked ~ .wf-grid .wf-out[data-step="${id}"]`)
  })

  test('the markup renders the radios before the UI they drive', () => {
    expect(PAGE.indexOf('id="it-{{ tab.id }}"')).toBeLessThan(PAGE.indexOf('<div class="tabs-ui">'))
    expect(PAGE.indexOf('id="wf-{{ step.id }}"')).toBeLessThan(PAGE.indexOf('<div class="wf-grid">'))
    expect(PAGE.indexOf('id="hero-pause"')).toBeLessThan(PAGE.indexOf('hero-desktop-card'))
  })

  test('Play/Pause pauses both the desktop and the phone pane', () => {
    expect(CSS).toMatch(/\.hero-pause-input:checked ~ \.hero-backdrop \*[^{]*\{[^}]*animation-play-state:\s*paused/)
    expect(PAGE).toContain('class="bento-pane hero-backdrop hero-desktop-card"')
    expect(PAGE).toContain('class="bento-pane hero-backdrop hero-phone-card"')
  })

  test('reduced motion shows every line finished and hides the pause control', () => {
    const block = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)', HOME_START))
    expect(block).toMatch(/\.typed \{\s*animation: none;/)
    expect(block).toContain('.hero-pause-btn { display: none; }')
    expect(block).toContain('.phone-mail { animation: none; }')
  })

  test('a typed line rests on its finished state, not on the animation fill', () => {
    const start = CSS.indexOf('  .typed {', HOME_START)
    const rule = CSS.slice(start, CSS.indexOf('}', start))
    expect(rule).not.toContain('clip-path: inset(0 100%')
    expect(rule).toContain('backwards')
    expect(rule).not.toMatch(/\bboth\b|\bforwards\b/)
  })

  test('every rule is scoped to the page that renders the bento', () => {
    // A stray unscoped .crumb or .tab-pill would reach the issue page and the
    // other marketing pages, which share the layout group. The hero's
    // breadcrumbs are hero-crumb for exactly that reason.
    const home = read('resources/data/home-css.ts')
    expect(home).toContain('export const HOME = \'html:has(meta[name="stx-layout-group"][content="marketing"]):has(.home-bento)\'')
    expect(home).not.toMatch(/^\s*\.crumb\b/m)
    expect(PAGE).toContain('<div class="home-bento">')
  })

  test('long SDK lines scroll inside their card instead of wrapping', () => {
    expect(CSS).toMatch(/\.term-scroll \{ overflow-x: auto; \}/)
    expect(CSS).toMatch(/\.term-scroll > \.typed \{ white-space: pre; width: max-content;/)
    // A scrolling region has to be reachable from the keyboard.
    expect(PAGE).toContain('class="term-body term-scroll" tabindex="0" aria-label="{{ tab.panelTitle }}"')
  })

  test('code reads as typed, without arrow ligatures', () => {
    expect(CSS).toMatch(/\.term-surface \*, & \.wf-command, & \.wf-command \*, & \.hero-snippet \* \{ font-variant-ligatures: none;|\.term-surface \*, \.wf-command, \.wf-command \*, \.hero-snippet \* \{ font-variant-ligatures: none;/)
  })
})

describe('first paint stays cheap and readable', () => {
  test('offscreen bands and the stacked hero panes skip rendering', () => {
    expect(CSS).toMatch(/#features, #how \{\s*content-visibility: auto;\s*contain-intrinsic-size: auto \d+px;/)
    expect(CSS).toMatch(/\.hero-desktop-card, \.hero-phone-card \{\s*content-visibility: auto;/)
  })

  test('no text animation fades, so a mid-animation contrast sample still passes', () => {
    for (const name of ['home-term-line', 'home-state-in', 'home-state-out', 'home-card-in']) {
      const start = CSS.indexOf(`@keyframes ${name} {`)
      expect(start).toBeGreaterThan(-1)
      const block = CSS.slice(start, CSS.indexOf('\n}', start))
      expect({ name, fades: block.includes('opacity') }).toEqual({ name, fades: false })
    }
  })

  test('the shared footer keeps AA contrast on the warmer light canvas', () => {
    // The layout's --text-3 (#74696c) is 4.24:1 on #ebe5e6; this is 5.16:1.
    expect(read('resources/data/home-css.ts')).toMatch(/const LIGHT_TOKENS = `--bento-canvas: #ebe5e6;[^`]*--text-3: #675c5f;/)
  })

  test('the wallpaper has a solid base color for contrast checks', () => {
    expect(CSS).toMatch(/\.hero-backdrop \{[^}]*linear-gradient[^}]*background-color: #6e221f;/)
  })
})

describe('the page contract', () => {
  test('no client script of its own', () => {
    expect(PAGE).not.toContain('<script')
    expect(INDEX).not.toContain('<script client>')
  })

  test('keeps the copy the deploy smoke check and the release gate look for', () => {
    expect(read('scripts/smoke-deployment.ts')).toContain('homeText: \'Error tracking for people who ship.\'')
    expect(read('scripts/validate-release.ts')).toContain('\'/\': [\'Error tracking for people who ship.\', \'From throw to triaged\']')
    expect(PAGE).toContain('<h1 id="hero-heading" class="home-title">Error tracking for people who ship.</h1>')
    expect(PAGE).toContain('<h2 id="how-heading">From throw to triaged.</h2>')
  })

  test('keeps the title, description and canonical URL', () => {
    expect(INDEX).toContain('title: "BugHQ - Error tracking for people who ship"')
    expect(INDEX).toContain('canonical: "https://bughq.org/"')
  })

  test('the FAQ is also structured data, from the same list', () => {
    expect(PAGE).toContain('\'@type\': \'FAQPage\'')
    expect(PAGE).toContain('@foreach (faqs as item)')
    expect(faqs.length).toBeGreaterThan(3)
  })

  test('signed-in visitors get the dashboard, not a second sign-up', () => {
    expect(INDEX).toContain('requestContext.cookie(\'auth-token\')')
    expect(PAGE.match(/to="\/dashboard"/g)).toHaveLength(2)
    expect(PAGE.match(/to="\/register"/g)).toHaveLength(2)
  })

  test('pillars and tabs link to pages that exist', () => {
    for (const href of [...pillars.map(p => p.href), ...integrationTabs.map(t => t.href)]) {
      const view = href === '/docs' ? 'docs.stx' : `${href.slice(1)}.stx`
      expect({ href, exists: Bun.file(join(ROOT, 'resources/views', view)).size > 0 }).toEqual({ href, exists: true })
    }
    expect(PAGE).toContain('<StxLink class="pillar" to="{{ pillar.href }}">')
  })

  test('the install commands name packages that exist', () => {
    // bughq/bughq-php is not on Packagist; the Laravel package is bughq/bughq-laravel.
    const source = PAGE + read('resources/data/home.ts')
    expect(source).toContain('bun add @bughq/sdk')
    expect(source).toContain('composer require bughq/bughq-laravel')
    expect(source).not.toContain('bughq-php')
  })

  test('no em or en dashes in the homepage, its data, its stylesheet or this file', () => {
    for (const path of ['resources/views/index.stx', 'resources/data/home.ts', 'resources/data/highlight.ts', 'resources/data/home-css.ts', 'tests/unit/marketing-rex-layout.test.ts'])
      expect({ path, dash: DASHES.test(read(path)) }).toEqual({ path, dash: false })
  })
})

describe('icon CSS', () => {
  test('the hugeicons the page and its scene data use generate', async () => {
    const source = INDEX + read('resources/data/home.ts')
    const icons = [...new Set([...source.matchAll(/i-hugeicons-[a-z0-9-]+/g)].map(m => m[0]))]
    expect(icons.length).toBeGreaterThan(5)
    const css = await generate(`<i class="${icons.join(' ')}"></i>`)
    expect(icons.filter(icon => !css.includes(icon))).toEqual([])
  })
})
