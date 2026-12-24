import type { DesktopBadgeTones, DesktopScheme, DesktopSidebarBadge, DesktopSidebarIconMode } from '@stacksjs/stx/native/desktop'
import { createDesktopAppearance, createDesktopInterface } from '@stacksjs/stx/native/desktop'
import { notifyOtherWindows, readCraftStorage, writeCraftStorage } from '../desktop-sync'

const io = {
  storagePrefix: 'bughq',
  readStorage: readCraftStorage,
  writeStorage: writeCraftStorage,
  notifyOtherWindows,
}

/** The app icon's crimson, from its lit top edge to its deep corner. */
const CRIMSON: Readonly<Record<DesktopScheme, DesktopBadgeTones>> = {
  light: { top: '#dd4a46', middle: '#c22724', bottom: '#b01d1c', edge: '#8c1414' },
  dark: { top: '#d44643', middle: '#b32321', bottom: '#9d1a19', edge: '#6f0f10' },
}

const appearance = createDesktopAppearance({
  ...io,
  defaults: { light: 'ivory-gallery', dark: 'oxblood-library' },
  surfaces: 'wash',
  brand: {
    badge: CRIMSON,
    // Oxblood Library is already red. Ivory Gallery's accent is a blue terminal
    // cursor, so BugHQ's crimson replaces it, in Rex's neutral light window: a
    // near-white sidebar beside a white pane.
    colors: {
      light: {
        accent: 'color(display-p3 0.78 0.16 0.16)',
        accentSolid: 'color(display-p3 0.80 0.17 0.16)',
        accentOnSolid: 'color(display-p3 1 1 1)',
        accentContainer: 'color(display-p3 0.99 0.93 0.93)',
        accentBorder: 'color(display-p3 0.80 0.17 0.16 / 0.24)',
        sidebarBackground: 'color(display-p3 0.996 0.996 0.996)',
        paneBackground: 'color(display-p3 0.992 0.992 0.992)',
      },
    },
  },
})

/** The saved interface choices: where the toolbar sits, how it behaves and how the window is dressed. */
export const shell = createDesktopInterface({
  ...io,
  sidebarPosition: { selected: appearance.selectedSidebarPosition, select: appearance.selectSidebarPosition },
})

export const defaultThemes = appearance.defaults
export const paletteFor = appearance.paletteFor
export const themeOptions = appearance.themeOptions
export const themeSwatches = appearance.themeSwatches
export const selectTheme = appearance.selectTheme
export const desktopTheme = appearance.desktopTheme
export const interfaceOptions = appearance.interfaceOptions
export const sidebarIconModeOptions = appearance.sidebarIconModeOptions
export const selectSidebarIconMode = appearance.selectSidebarIconMode
export const selectAppearanceMode = appearance.selectAppearanceMode
export const selectedExtendedPalette = appearance.selectedExtendedPalette
export const selectExtendedPalette = appearance.selectExtendedPalette
export const selectShortcutHintMode = appearance.selectShortcutHintMode
export const selectTintWindow = appearance.selectTintWindow
export const selectCompactSidebar = appearance.selectCompactSidebar
export const selectedLook = appearance.look
export const lookFromMessage = appearance.lookFromMessage

const PAGE_ICONS = {
  hotspots: { path: 'M12 3c2.4 3.2 6.5 6.4 6.5 11.2a6.5 6.5 0 1 1-13 0C5.5 10.7 8 8.3 9.5 6.5c.3 1.4 1.1 2.4 2.1 2.8-.1-2.4.2-4.6.4-6.3z' },
  // The ladybug has the most lines, so it is drawn a little thinner.
  issues: { path: 'M9 6.5a3 3 0 0 1 6 0 M7 10.5c0-1.5 1.3-2.5 2.8-2.5h4.4C15.7 8 17 9 17 10.5V14a5 5 0 0 1-10 0v-3.5z M12 10v9 M2.5 11H7 M17 11h4.5 M3.5 16.5l3.5-1.5 M20.5 16.5L17 15', strokeWidth: 1.9 },
  observability: { path: 'M2.5 12h4l2.5-6.5 4 13 2.5-6.5h6' },
  overview: { path: 'M4 4h6.5v6.5H4z M13.5 4H20v6.5h-6.5z M4 13.5h6.5V20H4z M13.5 13.5H20V20h-6.5z' },
  quotas: { path: 'M4.5 17.5a8 8 0 1 1 15 0 M12 15l4-4.5 M12 15a0.75 0.75 0 1 0 0.01 0' },
} satisfies Record<string, { path: string, strokeWidth?: number }>

/** A page's badge, in BugHQ's crimson on the default themes. */
export function sidebarBadge(page: keyof typeof PAGE_ICONS, scheme: DesktopScheme, themeId: string, mode?: DesktopSidebarIconMode): DesktopSidebarBadge {
  const { path, ...icon }: { path: string, strokeWidth?: number } = PAGE_ICONS[page]
  return appearance.sidebarBadge(path, scheme, themeId, { mode, ...icon })
}
