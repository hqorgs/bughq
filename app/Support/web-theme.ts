import type { DesktopScheme, DesktopThemeSwatch, RexDesktopPalette } from '@stacksjs/stx/native/desktop'
import { paletteFor, themeOptions, themeSwatches } from '@stacksjs/stx/native/desktop'

/**
 * The Rex theme catalog on the web dashboard (hqorgs/bughq#77, ported from
 * hqorgs/loghq#68).
 *
 * stx ships the 41 Rex palettes (14 light, 27 dark). Every HQ app offers the
 * same catalog and differs only in its default. bughq's default is the same
 * pair its macOS app opens with (resources/native/desktop/appearance.ts), and
 * a unit test keeps the two from drifting.
 *
 * The choice lives in two cookies, one per scheme, so the server can theme the
 * very first paint. A page prints `themeStyleTag(cookies)`, and the existing
 * sun/moon toggle still decides which of the two is showing, because the
 * overrides are written under the same four selectors config/css.ts uses.
 */
export const THEME_DEFAULTS = { light: 'ivory-gallery', dark: 'oxblood-library' } as const

export const THEME_COOKIES: Record<DesktopScheme, string> = {
  light: 'bughq_theme_light',
  dark: 'bughq_theme_dark',
}

/** One year, in seconds. The choice is a preference, not a session. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

/**
 * bughq's crimson, which the desktop app keeps on its default light theme in
 * place of Ivory Gallery's blue (appearance.ts `desktopTheme`). The web does
 * the same with the brand's own light accent from config/css.ts, so the
 * default dashboard stays red. Any other theme keeps its own accent.
 */
const IVORY_CRIMSON = { accent: '#B8343A', ink: '#ffffff', soft: '#fbeeee' } as const

const KNOWN: Record<DesktopScheme, Set<string>> = {
  light: new Set(themeOptions('light').map(o => o.value)),
  dark: new Set(themeOptions('dark').map(o => o.value)),
}

/** True when `id` is a catalog theme for `scheme`. */
export function isThemeId(scheme: DesktopScheme, id: unknown): id is string {
  return typeof id === 'string' && KNOWN[scheme].has(id)
}

/** The theme ids to render, from a cookie map. Anything unknown is the default. */
export function resolveThemeIds(cookies: Record<string, string | undefined> | undefined): Record<DesktopScheme, string> {
  const light = cookies?.[THEME_COOKIES.light]
  const dark = cookies?.[THEME_COOKIES.dark]
  return {
    light: isThemeId('light', light) ? light : THEME_DEFAULTS.light,
    dark: isThemeId('dark', dark) ? dark : THEME_DEFAULTS.dark,
  }
}

/** The palette to render for one scheme, with bughq's crimson on Ivory Gallery. */
export function webPalette(scheme: DesktopScheme, id: string): RexDesktopPalette {
  const p = paletteFor(scheme, id, THEME_DEFAULTS)
  if (scheme === 'light' && id === 'ivory-gallery') {
    return {
      ...p,
      accentSolid: IVORY_CRIMSON.accent,
      accentOnSolid: IVORY_CRIMSON.ink,
      accentContainer: IVORY_CRIMSON.soft,
    }
  }
  return p
}

/**
 * A palette mapped onto bughq's app tokens (config/css.ts `declarations()`).
 * Those are the only colors the app chrome reads: every utility (`bg-panel`,
 * `border-line`, `text-muted` ...) and every app rule goes through them.
 *
 * Left alone on purpose: --discord and --slack are brand colors, and the
 * `--stx-syntax-*` set is GitHub's light/dark pair, which already follows the
 * toggle and is tuned for contrast.
 */
export function themeTokens(p: RexDesktopPalette): Record<string, string> {
  const dark = p.appearance === 'dark'
  return {
    'color-scheme': p.appearance,
    '--bg': p.terminalBackground,
    '--panel': p.surfaceRaised,
    '--border': p.strokeSubtle,
    '--text': p.content,
    '--text-2': p.contentSecondary,
    // Rex has two text levels; the third sits a step closer to the background.
    '--text-3': `color-mix(in oklab, ${p.contentSecondary} 80%, ${p.terminalBackground})`,
    '--accent': p.accentSolid,
    '--accent-ink': p.accentOnSolid,
    '--accent-soft': p.accentContainer,
    '--rail': `color-mix(in srgb, ${p.accentSolid} ${dark ? 20 : 16}%, transparent)`,
    '--ok': p.success,
    '--warn': p.danger,
    // A recessed surface inside a panel: the panel nudged toward the ink.
    '--panel-2': `color-mix(in oklab, ${p.content} ${dark ? 5 : 4}%, ${p.surfaceRaised})`,
    '--border-2': `color-mix(in srgb, ${p.strokeSubtle} 60%, transparent)`,
    '--code': p.content,
    // Light code strips sit just under the panel; dark ones sink below the page.
    '--code-bg': dark
      ? `color-mix(in oklab, ${p.terminalBackground} 70%, black)`
      : `color-mix(in oklab, ${p.content} 3%, ${p.terminalBackground})`,
    '--app-tint': `color-mix(in srgb, ${p.accentSolid} ${dark ? 12 : 8}%, transparent)`,
  }
}

function block(selector: string, tokens: Record<string, string>): string {
  const body = Object.entries(tokens).map(([k, v]) => `${k}: ${v};`).join(' ')
  return `${selector} { ${body} }`
}

/**
 * The stylesheet for one light/dark pair, written under the same four
 * selectors as config/css.ts `paletteCss()`. It is unlayered and the base
 * tokens sit in a preflight layer, so it wins without a specificity fight.
 */
export function themeCss(ids: Record<DesktopScheme, string>): string {
  const light = themeTokens(webPalette('light', ids.light))
  const dark = themeTokens(webPalette('dark', ids.dark))
  return [
    block(':root', light),
    `@media (prefers-color-scheme: dark) { ${block(':root', dark)} }`,
    block(':root[data-theme="dark"]', dark),
    block(':root[data-theme="light"]', light),
  ].join('\n')
}

export interface ThemeHead {
  meta: { 'name': string, 'content': string, 'media'?: string, 'data-stx-theme-meta': '1' }[]
}

/**
 * The `useHead()` part: a `theme-color` per scheme, so a phone's browser bar
 * matches the theme.
 *
 * stx prints its own `color-scheme` and `theme-color` metas (white and black)
 * unless the page already has one marked `data-stx-theme-meta`, and the first
 * match wins, so ours carry that mark and replace the whole set, including
 * the `color-scheme` one, which keeps its value.
 *
 * The token overrides do NOT go through useHead. Its `style` entries never
 * reach the page in this stx: the metas from the same call render and the
 * style is dropped without a word (found in loghq#68). A page prints
 * `themeStyleTag()` raw instead, and stx lifts that tag into the head.
 */
export function themeHead(cookies: Record<string, string | undefined> | undefined): ThemeHead {
  const ids = resolveThemeIds(cookies)
  return {
    meta: [
      { 'name': 'color-scheme', 'content': 'dark light', 'data-stx-theme-meta': '1' },
      { 'name': 'theme-color', 'content': paletteFor('light', ids.light, THEME_DEFAULTS).backgroundHex, 'media': '(prefers-color-scheme: light)', 'data-stx-theme-meta': '1' },
      { 'name': 'theme-color', 'content': paletteFor('dark', ids.dark, THEME_DEFAULTS).backgroundHex, 'media': '(prefers-color-scheme: dark)', 'data-stx-theme-meta': '1' },
    ],
  }
}

/** The token overrides as a <style> tag, for a page to print with {!! !!}. */
export function themeStyleTag(cookies: Record<string, string | undefined> | undefined): string {
  return `<style data-bughq-theme>${themeCss(resolveThemeIds(cookies))}</style>`
}

export interface ThemeCard {
  id: string
  name: string
  scheme: DesktopScheme
  isDefault: boolean
  isOn: boolean
  /** Precomputed for the template, which should not branch inside attributes. */
  cls: string
  pressed: 'true' | 'false'
  /** Inline custom properties for the swatch: background, ink, accent, three ANSI hues. */
  style: string
}

/** The picker's cards for one scheme, the default first. */
export function themeCards(scheme: DesktopScheme, selected: string): ThemeCard[] {
  return themeSwatches(scheme, THEME_DEFAULTS).map((s: DesktopThemeSwatch) => {
    const accent = scheme === 'light' && s.id === 'ivory-gallery' ? IVORY_CRIMSON.accent : s.accentSolid
    return {
      id: s.id,
      name: s.name,
      scheme,
      isDefault: s.isDefault,
      isOn: s.id === selected,
      cls: s.id === selected ? 'theme-card is-on' : 'theme-card',
      pressed: s.id === selected ? 'true' : 'false',
      style: `--sw-bg: ${s.backgroundHex}; --sw-ink: ${s.foregroundHex}; --sw-accent: ${accent}; --sw-a: ${s.ansi[1] ?? accent}; --sw-b: ${s.ansi[2] ?? accent}; --sw-c: ${s.ansi[4] ?? accent};`,
    }
  })
}

/** The Set-Cookie value that stores `id` for `scheme`. */
export function themeCookie(scheme: DesktopScheme, id: string, secure: boolean): string {
  return `${THEME_COOKIES[scheme]}=${encodeURIComponent(id)}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax${secure ? '; secure' : ''}`
}
