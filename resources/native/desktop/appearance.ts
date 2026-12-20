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

// Keep the source gamut when blending the pane and selection over AppKit's sidebar material.
function blend(color: string, opacity: number): string {
  return color.replace(/\)$/, ` / ${opacity})`)
}

export function desktopTheme(scheme: Scheme, id: string) {
  const p = paletteFor(scheme, id)
  const dark = scheme === 'dark'
  return {
    ...p,
    canvas: { backgroundColor: blend(p.surfaceSubtle, dark ? 0.62 : 0.1) },
    pane: {
      borderWidth: 0.5,
      backgroundColor: blend(p.terminalBackground, dark ? 0.83 : 0.78),
      borderColor: blend(p.surfaceRaised, 0.9),
      shadowOpacity: 0.13,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 2 },
    },
    selection: {
      borderWidth: 0.5,
      backgroundColor: blend(p.surfaceRaised, dark ? 0.95 : 0.62),
      borderColor: blend(dark ? p.stroke : p.terminalBackground, 0.9),
      shadowOpacity: 0.14,
      shadowRadius: 5,
      shadowOffset: { width: 0, height: 1 },
    },
    plain: { hoverStyle: { backgroundColor: p.controlHover }, pressStyle: { backgroundColor: p.controlPressed }, backgroundColor: 'transparent', borderColor: 'transparent', shadowOpacity: 0 },
    text: { color: p.content },
    secondary: { color: p.contentSecondary },
    sidebarText: { color: blend(p.content, 0.7) },
    caption: { color: blend(p.content, 0.52) },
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
