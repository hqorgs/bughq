import { createDesktopTheme } from '@stacksjs/stx/native/desktop'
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

export function desktopTheme(scheme: Scheme, id: string) {
  const p = paletteFor(scheme, id)
  return {
    ...p,
    ...createDesktopTheme(scheme, p),
    sidebarIcon: { backgroundColor: scheme === 'dark' ? '#101214' : '#ffffff' },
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
