import type {
  DesktopAppearanceMode,
  DesktopScheme,
  DesktopShortcutHintMode,
  DesktopSidebarIconMode,
  DesktopSidebarPosition,
} from '@stacksjs/stx/native/desktop'
import { createDesktopAppearance, sidebarIconColor, sidebarIconTile as stxSidebarIconTile } from '@stacksjs/stx/native/desktop'
import { notifyOtherWindows, readCraftStorage, writeCraftStorage } from '../desktop-sync'

export type Scheme = DesktopScheme

const appearance = createDesktopAppearance({
  storagePrefix: 'bughq',
  defaults: { light: 'ivory-gallery', dark: 'oxblood-library' },
  readStorage: readCraftStorage,
  writeStorage: writeCraftStorage,
  notifyOtherWindows,
})

export const defaultThemes = appearance.defaults
export const paletteFor = appearance.paletteFor
export const themeOptions = appearance.themeOptions
export const themeSwatches = appearance.themeSwatches
export const selectedTheme = appearance.selectedTheme
export const selectTheme = appearance.selectTheme
export const desktopTheme: typeof appearance.desktopTheme = (scheme, id) => {
  const base = appearance.desktopTheme(scheme, id)
  // Keep BugHQ's signature crisp crimson-red identity on its default Light theme (Ivory Gallery)
  // instead of Ivory Gallery's blue terminal cursor, while letting users switch freely to any Rex theme.
  if (scheme === 'light' && base.id === 'ivory-gallery') {
    const crimson = 'color(display-p3 0.78 0.16 0.16)'
    const crimsonSolid = 'color(display-p3 0.80 0.17 0.16)'
    const crimsonSoft = 'color(display-p3 0.99 0.93 0.93)'
    const crimsonBorder = 'color(display-p3 0.80 0.17 0.16 / 0.24)'
    return {
      ...base,
      accent: crimson,
      accentSolid: crimsonSolid,
      accentOnSolid: 'color(display-p3 1 1 1)',
      accentContainer: crimsonSoft,
      primary: { backgroundColor: crimsonSolid, borderColor: crimsonSolid },
      onPrimary: { color: 'color(display-p3 1 1 1)' },
      link: { color: crimson },
      selected: { backgroundColor: crimsonSoft, borderColor: crimsonBorder },
      tint: { backgroundColor: crimsonSoft },
    }
  }
  return base
}
export const desktopThemeCss = appearance.cssVariables

export const interfaceOptions = appearance.interfaceOptions
export const sidebarIconModeOptions = appearance.sidebarIconModeOptions
export const selectedSidebarIconMode = appearance.selectedSidebarIconMode
export const selectSidebarIconMode = appearance.selectSidebarIconMode
export const selectedAppearanceMode = appearance.selectedAppearanceMode
export const selectAppearanceMode = appearance.selectAppearanceMode
export const selectedExtendedPalette = appearance.selectedExtendedPalette
export const selectExtendedPalette = appearance.selectExtendedPalette
export const selectedShortcutHintMode = appearance.selectedShortcutHintMode
export const selectShortcutHintMode = appearance.selectShortcutHintMode
export const selectedTintWindow = appearance.selectedTintWindow
export const selectTintWindow = appearance.selectTintWindow
export const selectedCompactSidebar = appearance.selectedCompactSidebar
export const selectCompactSidebar = appearance.selectCompactSidebar
export const selectedSidebarPosition = appearance.selectedSidebarPosition
export const selectSidebarPosition = appearance.selectSidebarPosition
export const sidebarIconUri = appearance.sidebarIconUri

export type {
  DesktopAppearanceMode,
  DesktopShortcutHintMode,
  DesktopSidebarIconMode,
  DesktopSidebarPosition,
}

export const SIDEBAR_ICON_PATHS: Readonly<Record<string, string>> = {
  "connect": "M15 7a4 4 0 0 0-3.87 5.01L5 18.14V21h2.86l1.14-1.14V18h2v-2h1.86l1.13-1.13A4 4 0 1 0 15 7z",
  "discovery": "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.35-4.35",
  "editor-ai": "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z M19 16v4 M17 18h4",
  "general": "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09A1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  "hotspots": "M12 22c-3.87 0-7-2.91-7-6.5 0-2.55 1.64-4.7 3.2-6.12.24 1.38.94 2.34 1.8 2.62.2-2.4 1.28-4.78 2.86-6.86C14.8 7.5 19 10.6 19 15.5c0 3.59-3.13 6.5-7 6.5z",
  "issues": "M9 8V7a3 3 0 0 1 6 0v1 M12 11v9 M7.5 10.5C7.5 9.12 8.62 8 10 8h4c1.38 0 2.5 1.12 2.5 2.5V15a4.5 4.5 0 0 1-9 0v-4.5z M4 10l3.5 1.5 M3.5 14.5H7.5 M4.5 19l3.5-1.5 M20 10l-3.5 1.5 M20.5 14.5h-4 M19.5 19L16 17.5",
  "observability": "M3 12h4l2.5-7 4 14 2.5-7H21",
  "overview": "M4 5.5A1.5 1.5 0 0 1 5.5 4H10v6H4V5.5z M14 4h4.5A1.5 1.5 0 0 1 20 5.5V10h-6V4z M4 14h6v6H5.5A1.5 1.5 0 0 1 4 18.5V14z M14 14h6v4.5a1.5 1.5 0 0 1-1.5 1.5H14v-6z",
  "quotas": "M5 17a7.5 7.5 0 1 1 14 0 M12 14l3.8-4.2 M12 14a1 1 0 1 1-2 0 1 1 0 0 1 2 0",
  "workspaces": "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z",
}

export function sidebarIcon(
  id: string,
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
  active = false,
): string {
  const path = SIDEBAR_ICON_PATHS[id]
  return path
    ? appearance.sidebarIconUri(path, scheme, themeId, { mode, active })
    : `bundle://sidebar/${id}.svg`
}

export function sidebarIconPath(id: string): string {
  return SIDEBAR_ICON_PATHS[id] ?? ''
}

export function sidebarIconStroke(
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
  active = false,
): string {
  const resolvedMode = mode ?? appearance.selectedSidebarIconMode()
  if (resolvedMode === 'theme' && scheme === 'light') {
    if (active)
      return '#ffffff'
    const resolvedId = appearance.paletteFor(scheme, themeId).id
    if (resolvedId === 'ivory-gallery')
      return '#cf222e'
  }
  if (resolvedMode === 'theme' && scheme === 'dark' && active)
    return '#ffffff'
  if (resolvedMode === 'rex-green')
    return scheme === 'dark' ? '#7bea84' : '#15803d'
  if (resolvedMode === 'monochrome')
    return active ? (scheme === 'dark' ? '#111827' : '#ffffff') : (scheme === 'dark' ? '#e5e7eb' : '#374151')
  return sidebarIconColor(appearance.paletteFor(scheme, themeId), resolvedMode)
}

export function sidebarIconTile(scheme: DesktopScheme, themeId?: string, active = false): string {
  const resolvedMode = appearance.selectedSidebarIconMode()
  const resolvedId = themeId ? appearance.paletteFor(scheme, themeId).id : ''
  if (scheme === 'light') {
    if (resolvedMode === 'monochrome')
      return active ? '#1f2937' : '#f3f4f6'
    if (resolvedMode === 'rex-green')
      return active ? '#16a34a' : '#f0fdf4'
    if (resolvedId === 'ivory-gallery')
      return active ? '#dc2626' : '#fef2f2'
    return active ? (appearance.paletteFor(scheme, themeId).accentSolid || '#dc2626') : '#ffffff'
  }
  if (active) {
    if (resolvedMode === 'rex-green')
      return '#16a34a'
    if (resolvedMode === 'monochrome')
      return '#e5e7eb'
    return resolvedId === 'oxblood-library' ? '#d9483f' : '#2d3138'
  }
  return stxSidebarIconTile(scheme, themeId ? appearance.paletteFor(scheme, themeId) : undefined)
}

export function sidebarIconBorder(scheme: DesktopScheme, themeId: string, active = false): string {
  const resolvedMode = appearance.selectedSidebarIconMode()
  if (active)
    return '#00000000'
  if (scheme === 'light') {
    if (resolvedMode === 'rex-green')
      return '#16a34a40'
    if (resolvedMode === 'monochrome')
      return '#0000001f'
    if (appearance.paletteFor(scheme, themeId).id === 'ivory-gallery')
      return '#dc262638'
    return '#00000022'
  }
  return '#ffffff26'
}
