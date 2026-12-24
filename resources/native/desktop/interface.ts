import type { DesktopSidebarIconMode } from '@stacksjs/stx/native/desktop'
import type { Scheme } from './appearance'
import { notifyOtherWindows, readCraftStorage, writeCraftStorage } from '../desktop-sync'
import { desktopTheme, selectedSidebarPosition, selectSidebarPosition } from './appearance'

/** Where the toolbar (the links to Overview, Issues and the rest) sits around the page. */
export type ToolbarLayout = 'above' | 'left' | 'right' | 'below'
export type ToolbarBehavior = 'always' | 'hover' | 'hidden'
export type InterfaceStyle = 'classic' | 'glass'
export type PaneMaterial = 'regular' | 'glass'
export type TabIconColor = 'always' | 'active' | 'never'

export interface InterfacePrefs {
  style: InterfaceStyle
  paneMaterial: PaneMaterial
  layout: ToolbarLayout
  behavior: ToolbarBehavior
  showIcons: boolean
  iconColor: TabIconColor
  fillTabs: boolean
}

type DesktopTheme = ReturnType<typeof desktopTheme>

export const INTERFACE_MESSAGE = 'bughq:interface'
const STORAGE_KEY = 'bughq.native.interface.v1'

export const LAYOUT_OPTIONS: ReadonlyArray<{ value: ToolbarLayout, label: string, symbol: string }> = [
  { value: 'above', label: 'Above', symbol: 'menubar.rectangle' },
  { value: 'left', label: 'Left', symbol: 'sidebar.left' },
  { value: 'right', label: 'Right', symbol: 'sidebar.right' },
  { value: 'below', label: 'Below', symbol: 'dock.rectangle' },
]
export const BEHAVIOR_OPTIONS: ReadonlyArray<{ value: ToolbarBehavior, label: string }> = [
  { value: 'always', label: 'Always show' },
  { value: 'hover', label: 'Show on hover' },
  { value: 'hidden', label: 'Hidden' },
]
export const STYLE_OPTIONS: ReadonlyArray<{ value: InterfaceStyle, label: string }> = [
  { value: 'classic', label: 'Classic' },
  { value: 'glass', label: 'Glass' },
]
export const PANE_OPTIONS: ReadonlyArray<{ value: PaneMaterial, label: string }> = [
  { value: 'regular', label: 'Regular' },
  { value: 'glass', label: 'Glass' },
]
export const ICON_COLOR_OPTIONS: ReadonlyArray<{ value: TabIconColor, label: string }> = [
  { value: 'always', label: 'Always' },
  { value: 'active', label: 'For active tab' },
  { value: 'never', label: 'Never' },
]

function oneOf<T extends string>(options: ReadonlyArray<{ value: T }>, value: unknown, fallback: T): T {
  return options.find(option => option.value === value)?.value ?? fallback
}

/** Reads whatever was stored, field by field: a bad or missing field falls back on its own. */
export function parseInterfacePrefs(raw: unknown, fallbackLayout: ToolbarLayout = 'left'): InterfacePrefs {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    style: oneOf(STYLE_OPTIONS, value.style, 'glass'),
    paneMaterial: oneOf(PANE_OPTIONS, value.paneMaterial, 'glass'),
    layout: oneOf(LAYOUT_OPTIONS, value.layout, fallbackLayout),
    behavior: oneOf(BEHAVIOR_OPTIONS, value.behavior, 'always'),
    showIcons: value.showIcons !== false,
    iconColor: oneOf(ICON_COLOR_OPTIONS, value.iconColor, 'always'),
    fillTabs: value.fillTabs === true,
  }
}

export function loadInterfacePrefs(): InterfacePrefs {
  let raw: unknown = null
  try {
    raw = JSON.parse(readCraftStorage(STORAGE_KEY) || 'null')
  }
  catch {}
  // Before there were four layouts there was a sidebar position: keep that choice.
  return parseInterfacePrefs(raw, selectedSidebarPosition())
}

/** Saves a change and tells the app's other windows, so the main window follows Settings at once. */
export function saveInterfacePrefs(change: Partial<InterfacePrefs>): InterfacePrefs {
  const next = parseInterfacePrefs({ ...loadInterfacePrefs(), ...change })
  writeCraftStorage(STORAGE_KEY, JSON.stringify(next))
  if (next.layout === 'left' || next.layout === 'right')
    selectSidebarPosition(next.layout)
  notifyOtherWindows({ type: INTERFACE_MESSAGE, prefs: next })
  return next
}

export function isHorizontal(layout: ToolbarLayout): boolean {
  return layout === 'above' || layout === 'below'
}

/** How much of its edge the toolbar takes. */
export const TOOLBAR_SIZE: Record<ToolbarLayout, number> = { above: 46, left: 240, right: 240, below: 46 }
const EDGE = 10

export interface PointerSpot { x: number, y: number, width: number, height: number }

/** Where the pointer is for a toolbar that hides: on its edge, over its place, or on the page. */
export function pointerZone(layout: ToolbarLayout, spot: PointerSpot): 'edge' | 'toolbar' | 'page' {
  const distance = {
    above: spot.y,
    left: spot.x,
    right: spot.width - spot.x,
    below: spot.height - spot.y,
  }[layout]
  if (distance <= EDGE)
    return 'edge'
  return distance <= TOOLBAR_SIZE[layout] ? 'toolbar' : 'page'
}

/** The View menu, with a check beside each current choice. */
export function viewMenuItems(prefs: InterfacePrefs): Array<Record<string, unknown>> {
  return [
    { id: 'toggle-toolbar', label: 'Toggle Toolbar', shortcut: 'ctrl+cmd+s', icon: 'sidebar.left' },
    { id: 'reveal-toolbar', label: 'Reveal Toolbar', shortcut: 'ctrl+cmd+t', icon: 'eye', disabled: prefs.behavior === 'always' },
    { separator: true },
    ...LAYOUT_OPTIONS.map(option => ({ id: `layout-${option.value}`, label: `Toolbar ${option.label}`, icon: option.symbol, checked: prefs.layout === option.value })),
    { separator: true },
    ...BEHAVIOR_OPTIONS.map(option => ({ id: `behavior-${option.value}`, label: `Toolbar: ${option.label}`, checked: prefs.behavior === option.value })),
    { separator: true },
    ...STYLE_OPTIONS.map(option => ({ id: `style-${option.value}`, label: `${option.label} Interface`, checked: prefs.style === option.value })),
    { separator: true },
    { id: 'back', label: 'Back', shortcut: 'cmd+[' },
    { id: 'forward', label: 'Forward', shortcut: 'cmd+]' },
  ]
}

/**
 * The change a View menu command asks for, or null when it is not one of them.
 * AppKit sends a menu command to the key window only, so both windows ask.
 */
export function interfaceCommand(id: string): Partial<InterfacePrefs> | null {
  const [group, value] = [id.slice(0, id.indexOf('-')), id.slice(id.indexOf('-') + 1)]
  if (group === 'layout' && LAYOUT_OPTIONS.some(option => option.value === value))
    return { layout: value as ToolbarLayout }
  if (group === 'behavior' && BEHAVIOR_OPTIONS.some(option => option.value === value))
    return { behavior: value as ToolbarBehavior }
  if (group === 'style' && STYLE_OPTIONS.some(option => option.value === value))
    return { style: value as InterfaceStyle }
  return null
}

/** `never` and an inactive tab under `active` draw the plain graphite badge. */
export function tabIconMode(mode: DesktopSidebarIconMode, color: TabIconColor, active: boolean): DesktopSidebarIconMode {
  return color === 'always' || (color === 'active' && active) ? mode : 'monochrome'
}

/** The same color at another opacity. */
export function withOpacity(color: string, opacity: number): string {
  return color.replace(/\s*(?:\/\s*[\d.]+\s*)?\)$/, opacity < 1 ? ` / ${opacity})` : ')')
}

/** The window without the theme in it: what "Tint with theme" turns off. */
const UNTINTED: Record<Scheme, string> = {
  light: 'color(display-p3 0.949 0.949 0.957)',
  dark: 'color(display-p3 0.145 0.145 0.153)',
}

const dressedThemeCache = new WeakMap<DesktopTheme, Map<string, DesktopTheme>>()

/**
 * Dresses a theme for the chosen interface style. Glass lets the desktop and
 * the window behind the pane through and lights the rims; Classic is opaque
 * and flat. Pane material only means something under Glass.
 */
export function dressTheme(
  theme: DesktopTheme,
  scheme: Scheme,
  look: Pick<InterfacePrefs, 'style' | 'paneMaterial'> & { tint: boolean },
): DesktopTheme {
  let byLook = dressedThemeCache.get(theme)
  if (!byLook) {
    byLook = new Map()
    dressedThemeCache.set(theme, byLook)
  }
  const cacheKey = `${scheme}|${look.style}|${look.paneMaterial}|${look.tint ? 1 : 0}`
  const cached = byLook.get(cacheKey)
  if (cached)
    return cached

  const dark = scheme === 'dark'
  const glass = look.style === 'glass'
  const chrome = look.tint ? theme.sidebarBackground : UNTINTED[scheme]
  const glassPane = glass && look.paneMaterial === 'glass'
  const dressed: DesktopTheme = {
    ...theme,
    canvas: { backgroundColor: withOpacity(chrome, glass ? (dark ? 0.72 : 0.9) : 1) },
    pane: {
      ...theme.pane,
      backgroundColor: withOpacity(theme.paneBackground, glassPane ? (dark ? 0.72 : 0.8) : 1),
      boxShadow: glass ? theme.pane.boxShadow : theme.pane.boxShadow.filter(shadow => !shadow.inset),
    },
  }
  const result: DesktopTheme = glass
    ? dressed
    : {
        ...dressed,
        selection: {
          ...theme.selection,
          backgroundColor: dark ? '#ffffff1f' : '#00000014',
          boxShadow: [],
        },
      }
  byLook.set(cacheKey, result)
  return result
}
