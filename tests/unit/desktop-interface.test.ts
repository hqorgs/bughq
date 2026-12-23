import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { desktopTheme } from '../../resources/native/desktop/appearance'
import {
  dressTheme,
  interfaceCommand,
  loadInterfacePrefs,
  parseInterfacePrefs,
  pointerZone,
  saveInterfacePrefs,
  tabIconMode,
  viewMenuItems,
  withOpacity,
} from '../../resources/native/desktop/interface'

const host = globalThis as Record<string, any>
const original = host.craft
let stored: Map<string, string>
let posted: any[]

beforeEach(() => {
  stored = new Map()
  posted = []
  host.craft = {
    storage: { getSync: (key: string) => stored.get(key) ?? null, setSync: (key: string, value: string) => stored.set(key, value) },
    desktop: { post: (message: unknown) => posted.push(message) },
  }
})
afterEach(() => {
  host.craft = original
})

describe('interface preferences', () => {
  it('starts as Rex does: a glass window with its toolbar always on the left', () => {
    expect(loadInterfacePrefs()).toEqual({
      style: 'glass',
      paneMaterial: 'glass',
      layout: 'left',
      behavior: 'always',
      showIcons: true,
      iconColor: 'always',
      fillTabs: false,
    })
  })

  it('keeps every saved choice, and tells the other windows about it', () => {
    saveInterfacePrefs({ layout: 'above' })
    saveInterfacePrefs({ behavior: 'hover', fillTabs: true })
    expect(loadInterfacePrefs()).toMatchObject({ layout: 'above', behavior: 'hover', fillTabs: true })
    const last = posted.filter(message => message.type === 'bughq:interface').at(-1)
    expect(last.prefs).toEqual(loadInterfacePrefs())
  })

  it('carries over a sidebar that was already on the right', () => {
    saveInterfacePrefs({ layout: 'right' })
    stored.delete('bughq.native.interface.v1')
    expect(loadInterfacePrefs().layout).toBe('right')
  })

  it('drops only the fields it cannot read', () => {
    expect(parseInterfacePrefs({ layout: 'sideways', behavior: 'hidden', showIcons: false }))
      .toMatchObject({ layout: 'left', behavior: 'hidden', showIcons: false })
    stored.set('bughq.native.interface.v1', '{broken')
    expect(loadInterfacePrefs().layout).toBe('left')
  })
})

describe('a toolbar that shows on hover', () => {
  it('finds the pointer on its edge, over the toolbar, or on the page, on every side', () => {
    const window = { width: 1180, height: 760 }
    const at = (layout: Parameters<typeof pointerZone>[0], x: number, y: number) => pointerZone(layout, { ...window, x, y })
    expect([at('above', 600, 5), at('above', 600, 40), at('above', 600, 47)]).toEqual(['edge', 'toolbar', 'page'])
    expect([at('below', 600, 755), at('below', 600, 720), at('below', 600, 700)]).toEqual(['edge', 'toolbar', 'page'])
    expect([at('left', 5, 300), at('left', 200, 300), at('left', 241, 300)]).toEqual(['edge', 'toolbar', 'page'])
    expect([at('right', 1175, 300), at('right', 1000, 300), at('right', 900, 300)]).toEqual(['edge', 'toolbar', 'page'])
  })
})

describe('the View menu', () => {
  it('checks the current choices and turns each command into its change', () => {
    const prefs = parseInterfacePrefs({ layout: 'below', behavior: 'hover', style: 'classic' })
    const items = viewMenuItems(prefs)
    expect(items.filter(item => item.checked).map(item => item.id)).toEqual(['layout-below', 'behavior-hover', 'style-classic'])
    for (const item of items.filter(item => 'checked' in item))
      expect(interfaceCommand(String(item.id))).not.toBeNull()
    expect(interfaceCommand('layout-above')).toEqual({ layout: 'above' })
    expect(interfaceCommand('layout-nowhere')).toBeNull()
    expect(interfaceCommand('refresh')).toBeNull()
  })
})

describe('the interface style', () => {
  it('is see-through in Glass and opaque in Classic, in both schemes', () => {
    for (const [scheme, id] of [['light', 'ivory-gallery'], ['dark', 'oxblood-library']] as const) {
      const theme = desktopTheme(scheme, id)
      const glass = dressTheme(theme, scheme, { style: 'glass', paneMaterial: 'glass', tint: true })
      const regular = dressTheme(theme, scheme, { style: 'glass', paneMaterial: 'regular', tint: true })
      const classic = dressTheme(theme, scheme, { style: 'classic', paneMaterial: 'glass', tint: true })
      expect(glass.canvas.backgroundColor).toContain(' / ')
      expect(glass.pane.backgroundColor).toContain(' / ')
      expect(regular.canvas.backgroundColor).toContain(' / ')
      expect(regular.pane.backgroundColor).not.toContain(' / ')
      expect(classic.canvas.backgroundColor).not.toContain(' / ')
      expect(classic.pane.backgroundColor).not.toContain(' / ')
      expect(classic.selection.boxShadow).toEqual([])
    }
  })

  it('takes the theme out of the window, not out of the page, without tint', () => {
    const theme = desktopTheme('dark', 'oxblood-library')
    const plain = dressTheme(theme, 'dark', { style: 'glass', paneMaterial: 'regular', tint: false })
    expect(plain.canvas.backgroundColor).not.toContain(theme.sidebarBackground.slice(0, -1))
    expect(plain.pane.backgroundColor).toBe(theme.paneBackground)
  })

  it('sets one opacity on a color, whether or not it had one', () => {
    expect(withOpacity('color(display-p3 1 1 1)', 0.5)).toBe('color(display-p3 1 1 1 / 0.5)')
    expect(withOpacity('color(display-p3 1 1 1 / 0.9)', 0.5)).toBe('color(display-p3 1 1 1 / 0.5)')
    expect(withOpacity('color(display-p3 1 1 1 / 0.9)', 1)).toBe('color(display-p3 1 1 1)')
  })

  it('colors tab icons always, on the active tab, or never', () => {
    expect(tabIconMode('theme', 'always', false)).toBe('theme')
    expect(tabIconMode('theme', 'active', true)).toBe('theme')
    expect(tabIconMode('theme', 'active', false)).toBe('monochrome')
    expect(tabIconMode('rex-green', 'never', true)).toBe('monochrome')
  })
})
