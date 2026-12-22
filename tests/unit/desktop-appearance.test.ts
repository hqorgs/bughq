import { describe, expect, it } from 'bun:test'
import { defaultThemes, desktopTheme, paletteFor, themeOptions } from '../../resources/native/desktop/appearance'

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
        for (const style of [theme.canvas, theme.pane, theme.selection, theme.primary, theme.card]) {
          expect(style.backgroundColor).toMatch(/^color\(display-p3 [\d.]+ [\d.]+ [\d.]+( \/ [\d.]+)?\)$/)
        }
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
        for (const { boxShadow } of [theme.pane, theme.selection]) {
          expect(boxShadow[0]).toHaveProperty('spreadDistance')
          expect(boxShadow.slice(-2)).toMatchObject([{ inset: true }, { inset: true }])
          expect(boxShadow.at(-1)?.offsetY).toBe(-boxShadow.at(-2)!.offsetY)
        }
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
