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
export const desktopTheme = appearance.desktopTheme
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
  "connect": "M21 17a5 5 0 1 1 3 2l-6 6h-5v-4l4-4z M25 13h.1",
  "discovery": "M24 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0z M23 20l5 5",
  "editor-ai": "M18 10c1 5 2 6 7 7-5 1-6 2-7 7-1-5-2-6-7-7 5-1 6-2 7-7z M26 8v5 M23.5 10.5h5 M26 21v4 M24 23h4",
  "general": "M23 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0z M18 9h4l.5 2 2 1 2-1 2 3-1.5 2v2l1.5 2-2 3-2-1-2 1-.5 2h-4l-.5-2-2-1-2 1-2-3 1.5-2v-2l-1.5-2 2-3 2 1 2-1z",
  "hotspots": "M20 25c-4 0-7-3-7-7 0-3 2-5 3-6 0 2 1 3 2 3 2-2 3-5 2-7 4 2 7 6 7 10 0 4-3 7-7 7z M17 23c-1-3 2-4 3-6 1 2 4 3 3 6",
  "issues": "M17 13a3 3 0 0 1 6 0 M15 15a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v4a5 5 0 0 1-10 0z M20 17v7 M12 12l3 3 M11 18h4 M12 24l3-3 M28 12l-3 3 M29 18h-4 M28 24l-3-3",
  "observability": "M10 18h5l3-9 4 16 3-10 2 3h3",
  "overview": "M12 10h6v5h-6z M22 10h6v5h-6z M12 19h6v5h-6z M22 19h6v5h-6z",
  "quotas": "M13 23a9 9 0 1 1 14 0 M20 11v1 M13 17h1 M26 17h1 M20 19l4-6 M21 19a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  "workspaces": "M11 13a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2z M11 16h18",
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
): string {
  return sidebarIconColor(appearance.paletteFor(scheme, themeId), mode ?? appearance.selectedSidebarIconMode())
}

export function sidebarIconTile(scheme: DesktopScheme, themeId?: string): string {
  return stxSidebarIconTile(scheme, themeId ? appearance.paletteFor(scheme, themeId) : undefined)
}
