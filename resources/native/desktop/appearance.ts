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
type DesktopTheme = ReturnType<typeof appearance.desktopTheme>

const black = (opacity: number): string => `color(display-p3 0 0 0 / ${opacity})`
const white = (opacity: number): string => `color(display-p3 1 1 1 / ${opacity})`

type RexSurfaceSlice = Pick<DesktopTheme, 'card' | 'button' | 'field' | 'track' | 'line' | 'selection'>

/**
 * Rex.app's surfaces, measured from its window at @2x. Groups are a flat wash of
 * ink with no outline, controls are a stronger wash of the same ink, and only
 * dividers draw a line. Being washes, they sit correctly on all 41 themes.
 */
function buildRexSurfaces(dark: boolean): RexSurfaceSlice {
  const ink = dark ? white : black
  return {
    card: { backgroundColor: ink(dark ? 0.045 : 0.03), borderColor: 'transparent', boxShadow: [] },
    button: { backgroundColor: ink(dark ? 0.09 : 0.055), borderColor: 'transparent', boxShadow: [] },
    field: { backgroundColor: ink(dark ? 0.06 : 0.04), borderColor: 'transparent' },
    track: { backgroundColor: ink(dark ? 0.08 : 0.055) },
    line: { borderColor: ink(dark ? 0.09 : 0.07) },
    // The active row: a glass capsule, brightest along its top and bottom rims.
    // Its hairline is a shadow because Rex draws it outside the 30 pt fill.
    selection: {
      borderWidth: 0,
      backgroundColor: dark ? '#ffffff24' : '#f7f8f9f2',
      borderColor: 'transparent',
      boxShadow: dark
        ? [
            { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#ffffff2e' },
            { offsetX: 0, offsetY: 1, blurRadius: 5, color: '#00000040' },
            { inset: true, offsetX: 0, offsetY: 1, blurRadius: 1, color: '#ffffff33' },
            { inset: true, offsetX: 0, offsetY: -1, blurRadius: 1, color: '#ffffff14' },
          ]
        : [
            { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#00000014' },
            { offsetX: 0, offsetY: 1, blurRadius: 5, color: '#00000014' },
            { inset: true, offsetX: 0, offsetY: 3.5, blurRadius: 4, color: '#ffffff' },
            { inset: true, offsetX: 0, offsetY: -3.5, blurRadius: 4, color: '#ffffff' },
          ],
    },
  } as RexSurfaceSlice
}

const REX_SURFACES: Readonly<Record<'light' | 'dark', RexSurfaceSlice>> = {
  light: buildRexSurfaces(false),
  dark: buildRexSurfaces(true),
}

const desktopThemeCache = new Map<string, DesktopTheme>()

export const desktopTheme: typeof appearance.desktopTheme = (scheme, id) => {
  const key = `${scheme}|${id ?? ''}`
  const cached = desktopThemeCache.get(key)
  if (cached)
    return cached

  const base = appearance.desktopTheme(scheme, id)
  const surfaces = REX_SURFACES[scheme === 'dark' ? 'dark' : 'light']
  const theme: DesktopTheme = {
    ...base,
    ...surfaces,
    // Field text keeps the palette's ink; only its surface is Rex's.
    field: { ...surfaces.field, color: base.field.color },
  }

  let resolved = theme
  // Keep BugHQ's signature crisp crimson-red identity on its default Light theme (Ivory Gallery)
  // instead of Ivory Gallery's blue terminal cursor, while letting users switch freely to any Rex theme.
  if (scheme === 'light' && base.id === 'ivory-gallery') {
    const crimson = 'color(display-p3 0.78 0.16 0.16)'
    const crimsonSolid = 'color(display-p3 0.80 0.17 0.16)'
    const crimsonSoft = 'color(display-p3 0.99 0.93 0.93)'
    const crimsonBorder = 'color(display-p3 0.80 0.17 0.16 / 0.24)'
    // Rex's light window is neutral: a near-white sidebar beside a white pane.
    const sidebarBackground = 'color(display-p3 0.996 0.996 0.996)'
    const paneBackground = 'color(display-p3 0.992 0.992 0.992)'
    resolved = {
      ...theme,
      sidebarBackground,
      paneBackground,
      canvas: { backgroundColor: sidebarBackground.replace(')', ' / 0.9)') },
      pane: { ...base.pane, backgroundColor: paneBackground.replace(')', ' / 0.96)') },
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

  if (desktopThemeCache.size >= 96)
    desktopThemeCache.clear()
  desktopThemeCache.set(key, resolved)
  return resolved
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
 * Rex.app's sidebar badge, measured from its window at @2x: a 20x16 pt white mat
 * with 5.75 pt corners, a soft neutral half-point rim, and an 18x14 pt screen
 * with 4.1 pt corners. The two corners are concentric, and nothing drops below.
 */
const SIDEBAR_ICON_FRAME_STYLES: Readonly<Record<DesktopScheme, Record<string, unknown>>> = {
  light: {
    backgroundColor: '#ffffff',
    borderRadius: 5.75,
    boxShadow: [
      { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#0000001c' },
      { offsetX: 0, offsetY: 0, spreadDistance: 1, color: '#0000000d' },
    ],
  },
  dark: {
    backgroundColor: '#ffffff2e',
    borderRadius: 5.75,
    boxShadow: [
      { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: '#00000059' },
      { offsetX: 0, offsetY: 0, spreadDistance: 1, color: '#00000033' },
    ],
  },
}

export function sidebarIconFrameStyle(scheme: DesktopScheme): Record<string, unknown> {
  return SIDEBAR_ICON_FRAME_STYLES[scheme === 'dark' ? 'dark' : 'light']
}

interface ScreenTones { top: string, middle: string, bottom: string, edge: string }

/** Rex's graphite screen: lit along the top, flat from the middle down. */
const GRAPHITE: Record<DesktopScheme, ScreenTones> = {
  light: { top: '#5a5b5f', middle: '#36383c', bottom: '#2a2c30', edge: '#1f2125' },
  dark: { top: '#505156', middle: '#303236', bottom: '#25272b', edge: '#16181b' },
}

/** The same light on BugHQ's crimson. */
const CRIMSON: Record<DesktopScheme, ScreenTones> = {
  light: { top: '#dd4a46', middle: '#c22724', bottom: '#b01d1c', edge: '#8c1414' },
  dark: { top: '#d44643', middle: '#b32321', bottom: '#9d1a19', edge: '#6f0f10' },
}

function buildScreenStyle(tones: ScreenTones): Record<string, unknown> {
  return {
    gradientDirection: 'to-b',
    gradientFrom: tones.top,
    gradientVia: tones.middle,
    gradientTo: tones.bottom,
    borderRadius: 4.1,
    boxShadow: [
      // The screen is 18.3x14.3 pt; the last fraction is this fringe.
      { offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: `${tones.edge}47` },
      // A dark lip first, the sheen just inside it, then the sides falling away.
      { inset: true, offsetX: 0, offsetY: 0, spreadDistance: 0.5, color: `${tones.edge}80` },
      { inset: true, offsetX: 0, offsetY: 1.5, blurRadius: 1, color: '#ffffff40' },
      { inset: true, offsetX: 0, offsetY: 0, blurRadius: 2.5, color: `${tones.edge}cc` },
    ],
  }
}

const SIDEBAR_ICON_SCREEN_STYLES: Readonly<Record<string, Record<string, unknown>>> = {
  'light:graphite': buildScreenStyle(GRAPHITE.light),
  'dark:graphite': buildScreenStyle(GRAPHITE.dark),
  'light:crimson': buildScreenStyle(CRIMSON.light),
  'dark:crimson': buildScreenStyle(CRIMSON.dark),
}

function usesGraphite(scheme: DesktopScheme, themeId: string, mode?: DesktopSidebarIconMode): boolean {
  if ((mode ?? appearance.selectedSidebarIconMode()) !== 'theme')
    return true
  const id = appearance.paletteFor(scheme, themeId).id
  return id !== defaultThemes.light && id !== defaultThemes.dark
}

/** The badge is the same whether or not its row is active: the capsule marks the selection. */
export function sidebarIconScreenStyle(
  scheme: DesktopScheme,
  themeId: string,
  mode?: DesktopSidebarIconMode,
): Record<string, unknown> {
  const family = usesGraphite(scheme, themeId, mode) ? 'graphite' : 'crimson'
  return SIDEBAR_ICON_SCREEN_STYLES[`${scheme === 'dark' ? 'dark' : 'light'}:${family}`]!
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
