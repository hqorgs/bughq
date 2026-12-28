import { themeOptions as catalogOptions } from '@stacksjs/stx/native/desktop'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { defaultThemes, desktopTheme, lookFromMessage, paletteFor, selectedLook, selectTheme, themeOptions } from '../../resources/native/desktop/appearance'

const P3 = /^color\(display-p3 [\d.]+ [\d.]+ [\d.]+( \/ [\d.]+)?\)$/

describe('native desktop appearance', () => {
  it('provides the full 41-theme Rex catalog as distinct, scheme-specific choices', () => {
    const light = themeOptions('light')
    const dark = themeOptions('dark')
    expect(light).toHaveLength(14)
    expect(dark).toHaveLength(27)
    expect(new Set([...light, ...dark].map(option => option.value)).size).toBe(41)
    for (const scheme of ['light', 'dark'] as const) {
      for (const option of themeOptions(scheme)) {
        const theme = desktopTheme(scheme, option.value)
        expect(theme.id).toBe(option.value)
        expect(theme.appearance).toBe(scheme)
        expect(theme.name).toBe(option.label)
        for (const style of [theme.canvas, theme.pane, theme.primary, theme.card]) {
          expect(style.backgroundColor).toMatch(P3)
        }
        // The selected row is Rex's liquid-glass pill, a translucent near-white,
        // in every theme, BugHQ's crimson default included.
        expect(theme.selection.backgroundColor).toMatch(/^#f[0-9a-f]f[0-9a-f]f[0-9a-f][0-9a-f]{2}$/)
      }
    }
  })

  it('uses the active palette for translucent panes and clears the shadow on deselection', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const { value } of themeOptions(scheme)) {
        const theme = desktopTheme(scheme, value)
        expect(theme.pane.boxShadow[0]).toMatchObject({ blendMode: scheme === 'dark' ? 'plusDarker' : 'normal' })
        const canvasFill = theme.sidebarBackground.slice(0, -1)
        const paneFill = theme.paneBackground.slice(0, -1)
        expect(theme.canvas.backgroundColor.startsWith(canvasFill)).toBe(true)
        expect(theme.pane.backgroundColor.startsWith(paneFill)).toBe(true)
        // Pane and pill alike: a hairline first, then a matched pair of rim
        // highlights, one along the top and one along the bottom.
        for (const { boxShadow } of [theme.pane, theme.selection]) {
          expect(boxShadow[0]).toHaveProperty('spreadDistance')
          expect(boxShadow.slice(-2)).toMatchObject([{ inset: true }, { inset: true }])
          expect(boxShadow.at(-1)?.offsetY).toBe(-boxShadow.at(-2)!.offsetY)
        }
        // The pill's outline sits outside its fill, as Rex draws it, so the
        // fill keeps the full row height.
        expect(theme.selection.borderWidth).toBe(0)
        expect(theme.plain.boxShadow).toEqual([])
      }
    }
  })

  it('defaults BugHQ to its distinct red-ish Rex theme pair and handles invalid IDs cleanly', () => {
    expect(defaultThemes).toEqual({ light: 'ivory-gallery', dark: 'oxblood-library' })
    expect(paletteFor('light', null).id).toBe('ivory-gallery')
    expect(paletteFor('dark', 'missing').id).toBe('oxblood-library')
    expect(paletteFor('light', 'oxblood-library').id).toBe('ivory-gallery')
    expect(paletteFor('dark', 'ivory-gallery').id).toBe('oxblood-library')
  })
})

/**
 * The Craft host as appearance.ts reaches it (desktop-sync reads
 * `globalThis.craft` on every call), with its storage and window messages
 * kept where a test can read them.
 */
function stubHost(saved: Record<string, string> = {}) {
  const store = { ...saved }
  const posted: Array<Record<string, unknown>> = []
  ;(globalThis as Record<string, unknown>).craft = {
    storage: { getSync: (key: string) => store[key] ?? null, setSync: (key: string, value: string) => { store[key] = value } },
    desktop: { post: (message: Record<string, unknown>) => posted.push(message) },
  }
  return { store, posted }
}

describe('saved themes (#65)', () => {
  beforeEach(() => stubHost())
  afterEach(() => { delete (globalThis as Record<string, unknown>).craft })

  it('opens on the defaults when nothing is saved', () => {
    expect(selectedLook()).toMatchObject({ light: 'ivory-gallery', dark: 'oxblood-library', appearanceMode: 'system' })
  })

  it('remembers a choice per scheme and tells the other windows', () => {
    const host = stubHost()
    expect(selectTheme('dark', 'abyssal-trench')).toBe('abyssal-trench')
    expect(selectTheme('light', 'merino-light')).toBe('merino-light')
    expect(host.store).toMatchObject({ 'bughq.desktop.theme.dark': 'abyssal-trench', 'bughq.desktop.theme.light': 'merino-light' })
    expect(selectedLook()).toMatchObject({ light: 'merino-light', dark: 'abyssal-trench' })
    expect(host.posted.map(m => [m.type, m.scheme, m.id])).toEqual([['bughq:theme', 'dark', 'abyssal-trench'], ['bughq:theme', 'light', 'merino-light']])
  })

  it('applies a choice another window sent, so open windows stay in step', () => {
    const host = stubHost()
    selectTheme('dark', 'static-noir')
    expect(lookFromMessage(host.posted[0]!)).toMatchObject({ dark: 'static-noir' })
    expect(lookFromMessage({ type: 'someone-else', id: 'static-noir' })).toBeNull()
  })

  it('a saved id that no longer exists opens the default, with no reset of the other scheme', () => {
    stubHost({ 'bughq.desktop.theme.dark': 'retired-theme', 'bughq.desktop.theme.light': 'merino-light' })
    expect(selectedLook()).toMatchObject({ light: 'merino-light', dark: 'oxblood-library' })
  })

  it('refuses an id from the other scheme instead of drawing a light theme in dark mode', () => {
    const host = stubHost()
    expect(selectTheme('dark', 'ivory-gallery')).toBe('oxblood-library')
    expect(host.store['bughq.desktop.theme.dark']).toBe('oxblood-library')
  })

  it('survives a host with no storage, falling back to the defaults', () => {
    ;(globalThis as Record<string, unknown>).craft = {}
    expect(() => selectTheme('dark', 'abyssal-trench')).not.toThrow()
    expect(selectedLook()).toMatchObject({ light: 'ivory-gallery', dark: 'oxblood-library' })
  })
})

describe('one catalog (#65)', () => {
  it('offers exactly the stx catalog, with no copy of its own', () => {
    for (const scheme of ['light', 'dark'] as const)
      expect(themeOptions(scheme).map(o => o.value)).toEqual(catalogOptions(scheme).map(o => o.value))
  })
})

/** WCAG 2 contrast of Display P3 colours, translucent ones laid over what is under them. */
type RGBA = [number, number, number, number]
function parse(color: string): RGBA {
  const p3 = color.match(/^color\(display-p3 ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/)
  if (p3)
    return [Number(p3[1]), Number(p3[2]), Number(p3[3]), p3[4] ? Number(p3[4]) : 1]
  const hex = color.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i)
  if (!hex)
    throw new Error(`unreadable colour ${color}`)
  const at = (i: number) => Number.parseInt(hex[1]!.slice(i, i + 2), 16) / 255
  return [at(0), at(2), at(4), hex[2] ? Number.parseInt(hex[2], 16) / 255 : 1]
}
const linear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
// The luminance row of the Display P3 (D65) to XYZ matrix.
const luminance = ([r, g, b]: RGBA) => 0.2289746 * linear(r) + 0.6917385 * linear(g) + 0.0792869 * linear(b)
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map(i => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as RGBA
function contrast(fg: string, bg: RGBA): number {
  const [a, b] = [luminance(over(parse(fg), bg)), luminance(bg)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

describe('legible in every theme (#65)', () => {
  // The faded caption and sidebar label colours stx derives miss 4.5:1 in up
  // to 32 palettes (stacksjs/stx#2368), so they are not held here yet. What
  // the app draws its body, selection, buttons and status with is.
  it('body text, the selection, the primary button and status colours clear WCAG AA', () => {
    const misses: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      for (const { value } of themeOptions(scheme)) {
        const theme = desktopTheme(scheme, value)
        const palette = paletteFor(scheme, value)
        const canvas = parse(theme.canvas.backgroundColor)
        const pane = over(parse(theme.pane.backgroundColor), canvas)
        const pill = over(parse(theme.selection.backgroundColor), canvas)
        const primary = over(parse(theme.primary.backgroundColor), pane)
        const checks: Array<[string, number, number]> = [
          ['text on the pane', contrast(theme.text.color, pane), 4.5],
          ['secondary text on the pane', contrast(theme.secondary.color, pane), 4.5],
          ['text on the selection', contrast(theme.text.color, pill), 4.5],
          ['the primary button label', contrast(theme.onPrimary.color, primary), 4.5],
          ['danger', contrast(palette.danger, pane), 3],
          ['success', contrast(palette.success, pane), 3],
          ['warning', contrast(palette.warning, pane), 3],
          ['accent', contrast(palette.accent, pane), 3],
        ]
        for (const [what, ratio, floor] of checks) {
          if (ratio < floor)
            misses.push(`${value}: ${what} ${ratio.toFixed(2)}`)
        }
      }
    }
    expect(misses).toEqual([])
  })
})
