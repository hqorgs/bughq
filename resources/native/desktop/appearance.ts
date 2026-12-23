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
  // Exact Rex.app liquid-glass active sidebar pill contrast across dark & light modes
  // (bright frosted capsule, crisp rim highlight, recessed inactive rows).
  const isDark = scheme === 'dark'
  return {
    ...base,
    selection: {
      borderWidth: 0.75,
      backgroundColor: isDark ? '#ffffff29' : '#ffffffeb',
      borderColor: isDark ? '#ffffff3d' : '#0000001a',
      boxShadow: isDark
        ? [
            { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#00000024' },
            { offsetX: 0, offsetY: 2, blurRadius: 6, color: '#00000047' },
            { inset: true, offsetX: 0, offsetY: 1, blurRadius: 0, color: '#ffffff3d' },
          ]
        : [
            { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#0000000d' },
            { offsetX: 0, offsetY: 2, blurRadius: 4, color: '#00000014' },
            { inset: true, offsetX: 0, offsetY: 1, blurRadius: 0, color: '#fffffff0' },
          ],
    },
    sidebarText: { color: isDark ? '#ffffff9e' : '#000000ad' },
  }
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
  "hotspots": "M12 3c2.4 3.2 6.5 6.4 6.5 11.2a6.5 6.5 0 1 1-13 0C5.5 10.7 8 8.3 9.5 6.5c.3 1.4 1.1 2.4 2.1 2.8-.1-2.4.2-4.6.4-6.3z",
  "issues": "M9 6.5a3 3 0 0 1 6 0 M7 10.5c0-1.5 1.3-2.5 2.8-2.5h4.4C15.7 8 17 9 17 10.5V14a5 5 0 0 1-10 0v-3.5z M12 10v9 M2.5 11H7 M17 11h4.5 M3.5 16.5l3.5-1.5 M20.5 16.5L17 15",
  "observability": "M2.5 12h4l2.5-6.5 4 13 2.5-6.5h6",
  "overview": "M4 4h6.5v6.5H4z M13.5 4H20v6.5h-6.5z M4 13.5h6.5V20H4z M13.5 13.5H20V20h-6.5z",
  "quotas": "M4.5 17.5a8 8 0 1 1 15 0 M12 15l4-4.5 M12 15a0.75 0.75 0 1 0 0.01 0",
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

/**
 * Outer metallic bezel + white cushion frame matching Rex.app's exact
 * 22×18 pt sidebar mini-screen proportions (measured @2x: 42×34 px outer,
 * 1pt silver rim, pure white inner cushion mat, subtle floating drop shadow).
 */
// themeId is kept for the shared (scheme, themeId, ...) call shape; the frame is
// the same in every theme.
// eslint-disable-next-line pickier/no-unused-vars
export function sidebarIconFrameStyle(
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
  active = false,
): Record<string, unknown> {
  const dark = scheme === 'dark'
  if (dark) {
    return {
      backgroundColor: '#282c32',
      borderColor: active ? '#ffffff66' : '#ffffff48',
      borderWidth: 0.75,
      boxShadow: [
        { offsetX: 0, offsetY: 1, blurRadius: 2.5, color: '#00000080' },
        { inset: true, offsetX: 0, offsetY: 0.75, blurRadius: 0.5, color: '#ffffff24' },
      ],
    }
  }
  return {
    backgroundColor: '#ffffff',
    borderColor: active ? '#c4c7cd' : '#d2d5da',
    borderWidth: 0.75,
    boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 2, color: '#00000022' }],
  }
}

/**
 * Inner 18×14 pt glossy miniature screen (exact 1.286 aspect ratio from Rex.app).
 * Uses native AppKit CAGradientLayer + inset specular rim + deep bottom cavity.
 * Identical physical badge across active and inactive rows — row pill marks selection.
 */
export function sidebarIconScreenStyle(
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
  active = false,
): Record<string, unknown> {
  const resolvedMode = mode ?? appearance.selectedSidebarIconMode()
  const resolvedId = appearance.paletteFor(scheme, themeId).id
  const dark = scheme === 'dark'

  // Classic Rex Green & Monochrome modes use the exact deep Rex graphite glass screen.
  if (resolvedMode === 'rex-green' || resolvedMode === 'monochrome') {
    return {
      gradientDirection: 'to-b',
      gradientFrom: dark ? '#454a52' : '#60646c',
      gradientVia: dark ? '#272b30' : '#3a3e46',
      gradientTo: dark ? '#171a1e' : '#262930',
      borderColor: dark ? '#0d0f12' : '#2c2f36',
      borderWidth: 0.5,
      boxShadow: [
        { inset: true, offsetX: 0, offsetY: 1, blurRadius: 1, color: active ? '#ffffff5c' : '#ffffff46' },
        { inset: true, offsetX: 0, offsetY: -1, blurRadius: 1.5, color: '#00000073' },
      ],
    }
  }

  // BugHQ default Light & Dark pairs: crisp luminous crimson mini-screen (high contrast with pure white glyphs).
  if (resolvedId === 'ivory-gallery' || resolvedId === 'oxblood-library') {
    if (dark) {
      return {
        gradientDirection: 'to-b',
        gradientFrom: '#e04f4f',
        gradientVia: '#ad2023',
        gradientTo: '#621013',
        borderColor: '#36080a',
        borderWidth: 0.5,
        boxShadow: [
          { inset: true, offsetX: 0, offsetY: 1, blurRadius: 1, color: '#ffffff5c' },
          { inset: true, offsetX: 0, offsetY: -1, blurRadius: 1.5, color: '#00000073' },
        ],
      }
    }
    return {
      gradientDirection: 'to-b',
      gradientFrom: '#e65050',
      gradientVia: '#c21f21',
      gradientTo: '#841517',
      borderColor: '#661012',
      borderWidth: 0.5,
      boxShadow: [
        { inset: true, offsetX: 0, offsetY: 1, blurRadius: 1, color: '#ffffff52' },
        { inset: true, offsetX: 0, offsetY: -1, blurRadius: 1.5, color: '#0000004d' },
      ],
    }
  }

  // Any other selected Rex theme: deep glossy slate mini-screen so luminous accent glyph pops sharply.
  return {
    gradientDirection: 'to-b',
    gradientFrom: dark ? '#454a52' : '#60646c',
    gradientVia: dark ? '#272b30' : '#3a3e46',
    gradientTo: dark ? '#171a1e' : '#262930',
    borderColor: dark ? '#0d0f12' : '#2c2f36',
    borderWidth: 0.5,
    boxShadow: [
      { inset: true, offsetX: 0, offsetY: 1, blurRadius: 1, color: active ? '#ffffff5c' : '#ffffff46' },
      { inset: true, offsetX: 0, offsetY: -1, blurRadius: 1.5, color: '#00000073' },
    ],
  }
}

export function sidebarIconStroke(
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
  _active = false,
): string {
  const resolvedMode = mode ?? appearance.selectedSidebarIconMode()
  if (resolvedMode === 'rex-green')
    return '#a3efa1'
  if (resolvedMode === 'monochrome')
    return '#f1f5f9'
  const resolvedId = appearance.paletteFor(scheme, themeId).id
  if (resolvedId === 'ivory-gallery' || resolvedId === 'oxblood-library')
    return '#ffffff'
  return sidebarIconColor(appearance.paletteFor(scheme, themeId), resolvedMode)
}

export function sidebarIconTile(scheme: DesktopScheme, themeId?: string, _active = false): string {
  const resolvedMode = appearance.selectedSidebarIconMode()
  const resolvedId = themeId ? appearance.paletteFor(scheme, themeId).id : ''
  if (resolvedMode === 'rex-green' || resolvedMode === 'monochrome')
    return '#3b3e45'
  if (resolvedId === 'ivory-gallery')
    return '#be1e1e'
  if (resolvedId === 'oxblood-library')
    return '#9e2121'
  return stxSidebarIconTile(scheme, themeId ? appearance.paletteFor(scheme, themeId) : undefined)
}

// themeId is kept for the shared call shape; the border is the same in every theme.
// eslint-disable-next-line pickier/no-unused-vars
export function sidebarIconBorder(scheme: DesktopScheme, themeId: string, _active = false): string {
  return scheme === 'dark' ? '#ffffff2c' : '#d4d6da'
}
