import { notifyOtherWindows, readCraftStorage, writeCraftStorage } from '../desktop-sync'
import palettes from './palettes.json'

export type Scheme = 'light' | 'dark'

const defaults = { light: 'merino-light', dark: 'abyssal-trench' }
const key = (scheme: Scheme) => `bughq.desktop.theme.${scheme}`

export function paletteFor(scheme: Scheme, id: string | null) {
  return palettes.find(item => item.appearance === scheme && item.id === id)
    ?? palettes.find(item => item.id === defaults[scheme])!
}

export function themeOptions(scheme: Scheme) {
  return palettes.filter(item => item.appearance === scheme).map(item => ({ label: item.name, value: item.id }))
}

export function selectedTheme(scheme: Scheme): string {
  return paletteFor(scheme, readCraftStorage(key(scheme))).id
}

export function selectTheme(scheme: Scheme, value: string): string {
  const id = paletteFor(scheme, value).id
  writeCraftStorage(key(scheme), id)
  notifyOtherWindows({ type: 'bughq:theme', scheme, id })
  return id
}

// Keep the source gamut when blending the pane and selection over AppKit's backdrop.
function blend(color: string, opacity: number): string {
  return color.replace(/\)$/, ` / ${opacity})`)
}

export function desktopTheme(scheme: Scheme, id: string) {
  const p = paletteFor(scheme, id)
  const dark = scheme === 'dark'
  const black = (opacity: number) => blend('color(display-p3 0 0 0)', opacity)
  const white = (opacity: number) => blend('color(display-p3 1 1 1)', opacity)
  // Horizontal highlights extend farther into the pane than the side rim.
  const highlights = (blurRadius: number, opacity: number, depth = 0, side = 0) => [-1, 1].map(direction => ({
    inset: true,
    offsetX: direction * side,
    offsetY: direction * (blurRadius + depth),
    spreadDistance: -blurRadius,
    blurRadius,
    color: white(opacity),
  }))
  return {
    ...p,
    canvas: { backgroundColor: blend(p.terminalBackground, dark ? 0.44 : 0.14) },
    pane: {
      backgroundColor: blend(p.terminalBackground, dark ? 0.775 : 0.6),
      boxShadow: [
        { offsetX: 0, offsetY: 0, spreadDistance: 1, color: black(dark ? 0.38 : 0.045) },
        { offsetX: 0, offsetY: dark ? 4 : 2, blurRadius: dark ? 7 : 20, color: black(dark ? 0.27 : 0.105) },
        { inset: true, offsetX: 0, offsetY: 0, spreadDistance: 1, color: white(dark ? 0.04 : 0.55) },
        ...highlights(0, dark ? 0.04 : 0.88, 1, 0.5),
        ...highlights(5.5, dark ? 0.215 : 1, dark ? 0 : 2.5),
      ],
    },
    selection: {
      borderWidth: 0.5,
      backgroundColor: dark ? blend(p.content, 0.16) : blend(p.surfaceRaised, 0.54),
      borderColor: white(dark ? 0.16 : 0.96),
      boxShadow: [
        { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: black(dark ? 0.01 : 0.06) },
        { offsetX: 0, offsetY: 1, blurRadius: 9, color: black(dark ? 0.015 : 0.085) },
        ...highlights(0, dark ? 0.12 : 0.96, 1),
        ...highlights(5.5, dark ? 0.2 : 1, dark ? 0 : 1.5),
      ],
    },
    plain: { hoverStyle: { backgroundColor: p.controlHover }, pressStyle: { backgroundColor: p.controlPressed }, backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: [] },
    text: { color: p.content },
    secondary: { color: p.contentSecondary },
    sidebarText: { color: blend(p.content, 0.72) },
    caption: { color: blend(p.content, 0.54) },
    card: { backgroundColor: p.controlHover, borderColor: p.strokeSubtle },
    field: { backgroundColor: p.surfaceRaised, borderColor: p.stroke, color: p.content },
    button: { backgroundColor: p.controlPressed, borderColor: p.strokeSubtle },
    primary: { backgroundColor: p.accentSolid, borderColor: p.accentSolid },
    onPrimary: { color: p.accentOnSolid },
    line: { borderColor: p.strokeSubtle },
    track: { backgroundColor: p.controlPressed },
    link: { color: p.accent },
    selected: { backgroundColor: p.accentContainer, borderColor: p.accent },
    dangerTint: { backgroundColor: p.dangerContainer },
    tint: { backgroundColor: p.accentContainer },
    warningTint: { backgroundColor: p.warningContainer, borderColor: p.strokeSubtle },
    dotMuted: { backgroundColor: p.contentSecondary },
    dotSuccess: { backgroundColor: p.success },
    dotWarning: { backgroundColor: p.warning },
    dotDanger: { backgroundColor: p.danger },
    good: { color: p.success },
    alert: { color: p.danger },
    caution: { color: p.warning },
  }
}
