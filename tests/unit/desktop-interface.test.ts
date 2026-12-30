import type { DesktopToolbarLayout } from '@stacksjs/stx/native/desktop'
import { dressDesktopTheme } from '@stacksjs/stx/native/desktop'
import { compileNativeBundle } from '@stacksjs/stx/native'
import { mountNativeScreen } from '@stacksjs/stx/native/testing'
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { resolve } from 'node:path'
import { desktopTheme, sidebarBadge } from '../../resources/native/desktop/appearance'

const root = resolve(import.meta.dir, '../..')
const pages = ['overview', 'issues', 'hotspots', 'observability', 'quotas']
const layouts: DesktopToolbarLayout[] = ['above', 'left', 'right', 'below']
const profile = { id: 'p1', name: 'Shop', project: 'shop', url: 'https://bug.test', readKey: 'sample', source: 'saved' }
const issue = { title: 'Broken', level: 'error', count: 1, users: 1, culprit: 'app/a.ts:1', firstSeen: '2026-01-01T00:00:00Z', lastSeen: '2026-01-01T00:00:00Z' }
const issues = [{ ...issue, id: 'a', status: 'unresolved' }, { ...issue, id: 'b', status: 'unresolved' }]

let code = ''
beforeAll(async () => {
  const screens = { Main: 'resources/native/desktop/Main.stx', Settings: 'resources/native/desktop/Settings.stx' }
  code = (await compileNativeBundle({ root, screens: Object.fromEntries(Object.entries(screens).map(([name, file]) => [name, resolve(root, file)])), initialScreen: 'Main' })).code
}, 30000)

const open: Array<() => void> = []
afterAll(() => open.forEach(close => close()))

/** A window of the app on its own preference store, with the host's side of the bridge in reach. */
async function launch(name: 'Main' | 'Settings', storage: Record<string, string> = {}) {
  const host = {
    command: (_id: string) => {},
    message: (_message: unknown) => {},
    modifiers: (_held: { command: boolean }) => {},
    sent: [] as unknown[],
    menus: [] as Array<{ label: string, items: Array<{ id?: string, checked?: boolean }> }>,
  }
  const off = () => {}
  const screen = mountNativeScreen(code, name, {
    platform: 'macos',
    reducedMotion: true,
    api: () => { throw new Error('offline') },
    storage: {
      'bughq.native.profiles.v1': JSON.stringify({ activeId: 'p1', profiles: [profile] }),
      'bughq.native.dashCache.v1.p1': JSON.stringify({ issues, usage: [], fetchedAt: '10:00' }),
      ...storage,
    },
    craft: {
      appearance: { onChange: () => off },
      desktop: {
        onCommand(handler: typeof host.command) { host.command = handler; return off },
        onMessage(handler: typeof host.message) { host.message = handler; return off },
        onModifiers(handler: typeof host.modifiers) { host.modifiers = handler; return off },
        post(message: unknown) { host.sent.push(message) },
        setMenus(menus: typeof host.menus) { host.menus = menus },
      },
    },
  })
  open.push(() => screen.unmount())
  const node = (id: string) => screen.byTestID(id)
  // The window works behind its launch splash, so there is no need to wait that out.
  if (name === 'Main')
    await screen.waitFor(() => host.menus.length > 0, 'the main window')
  const act = async (change: () => void) => {
    change()
    await screen.settle()
  }
  return { screen, host, node, act }
}

const saved = (prefs: object) => ({ 'bughq.native.interface.v1': JSON.stringify(prefs) })
const isSelected = (node: { props: Record<string, any> } | undefined) => node?.props.accessibilityState?.selected === true

describe('the toolbar', () => {
  it('sits on the chosen edge with the page beside it, and opens every page from there', async () => {
    const docked = {
      above: { marginTop: 46, marginLeft: 8, marginRight: 8, marginBottom: 8 },
      left: { marginTop: 8, marginLeft: 240, marginRight: 8, marginBottom: 8 },
      right: { marginTop: 8, marginLeft: 8, marginRight: 240, marginBottom: 8 },
      below: { marginTop: 8, marginLeft: 8, marginRight: 8, marginBottom: 46 },
    }
    await Promise.all(layouts.map(async (layout) => {
      const { screen, node, act } = await launch('Main', saved({ layout }))
      const [bar, link] = layout === 'left' || layout === 'right' ? ['sidebar', 'nav-'] : ['topbar', 'tab-']
      expect(node(bar)).toBeDefined()
      expect(node(bar === 'sidebar' ? 'topbar' : 'sidebar')).toBeUndefined()
      expect(node('workspace')?.style).toMatchObject(docked[layout])
      expect(node(link + 'issues')?.props.accessibilityLabel).toBe('Issues, 2')
      for (const page of pages) {
        await act(() => screen.press(node(link + page)!))
        expect(pages.filter(id => isSelected(node(link + id)))).toEqual([page])
      }
      expect(screen.mutationErrors).toEqual([])
    }))
  }, 30000)

  it('keeps a sidebar that was on the right before there were four layouts', async () => {
    const { node } = await launch('Main', { 'bughq.desktop.sidebarPosition': 'right' })
    expect(node('workspace')?.style).toMatchObject({ marginLeft: 8, marginRight: 240 })
  }, 15000)

  it('shows at its edge under Show on hover, and hides when the pointer leaves', async () => {
    const { screen, node, act } = await launch('Main', saved({ behavior: 'hover' }))
    const move = (x: number) => act(() => screen.press(node('toolbar-hover-sensor')!, 'onPointerMove', { x, y: 300, width: 1180, height: 760 }))
    await move(600)
    expect(node('sidebar')).toBeUndefined()
    await move(3)
    expect(node('sidebar')).toBeDefined()
    expect(node('workspace')?.style).toMatchObject({ marginLeft: 8 })
    await move(700)
    await screen.waitFor(() => !node('sidebar'), 'the toolbar to hide')
  }, 15000)

  it('follows the View menu and tells the other windows', async () => {
    const { host, node, act } = await launch('Main')
    const checked = () => host.menus.find(menu => menu.label === 'View')?.items.filter(item => item.checked).map(item => item.id)
    expect(checked()).toEqual(['layout-left', 'behavior-always', 'style-glass'])
    await act(() => host.command('toggle-toolbar'))
    expect(node('sidebar')).toBeUndefined()
    await act(() => host.command('toggle-toolbar'))
    expect(node('sidebar')).toBeDefined()
    await act(() => host.command('behavior-hidden'))
    expect(checked()).toEqual(['layout-left', 'behavior-hidden', 'style-glass'])
    expect(host.sent.at(-1)).toMatchObject({ type: 'bughq:interface', prefs: { behavior: 'hidden' } })
    expect(node('sidebar')).toBeUndefined()
    await act(() => host.command('reveal-toolbar'))
    expect(node('sidebar')).toBeDefined()
    await act(() => host.command('escape'))
    expect(node('sidebar')).toBeUndefined()
  }, 15000)

  it('shows shortcuts in place of the count while Command is held', async () => {
    const { screen, host, act } = await launch('Main')
    const hints = () => screen.texts().filter(text => /^⌘[\dK,]$/.test(text)).sort()
    expect(hints()).toEqual([])
    await act(() => host.modifiers({ command: true }))
    expect(hints()).toEqual(['⌘,', '⌘1', '⌘2', '⌘3', '⌘4', '⌘5', '⌘K'])
    await act(() => host.modifiers({ command: false }))
    expect(hints()).toEqual([])
  }, 15000)
})

describe('Settings', () => {
  it('saves each choice, shows it in the preview and sends it to the main window', async () => {
    const main = await launch('Main')
    const settings = await launch('Settings', { 'stx:settings:bughq-settings': 'interface' })
    await settings.screen.waitFor(() => !!settings.node('layout-below'), 'the Interface pane')
    // Panes other than the one Settings opens on mount one per tick after the window draws.
    await settings.screen.waitFor(() => !!settings.node('light-theme'), 'the Themes pane')
    const relay = () => main.act(() => settings.host.sent.splice(0).forEach(message => main.host.message(message)))
    await settings.act(() => settings.screen.press(settings.node('layout-below')!))
    await relay()
    expect(isSelected(settings.node('layout-below'))).toBe(true)
    expect(main.node('topbar')).toBeDefined()
    await settings.act(() => settings.screen.press(settings.node('toolbar-behavior')!, 'onValueChange', { value: 'hidden' }))
    await relay()
    expect(main.node('topbar')).toBeUndefined()
    const pane = main.node('workspace')?.style.backgroundColor
    await settings.act(() => settings.screen.press(settings.node('light-theme')!, 'onValueChange', { value: 'merino-light' }))
    await relay()
    expect(main.node('workspace')?.style.backgroundColor).not.toBe(pane)
  }, 20000)
})

describe('the crimson', () => {
  const screens = (id: string, mode?: 'theme' | 'monochrome') => sidebarBadge('issues', 'light', id, mode).screen.gradientVia

  it('colors the badges of the default themes only', () => {
    expect(screens('ivory-gallery', 'theme')).toBe('#c22724')
    expect(screens('merino-light', 'theme')).not.toBe('#c22724')
    expect(screens('ivory-gallery', 'monochrome')).not.toBe('#c22724')
    expect(sidebarBadge('issues', 'dark', 'oxblood-library', 'theme').screen.gradientVia).toBe('#b32321')
  })

  it('replaces the blue accent of the default light theme, in Glass and in Classic', () => {
    for (const style of ['glass', 'classic'] as const) {
      const theme = dressDesktopTheme(desktopTheme('light', 'ivory-gallery'), 'light', { style, paneMaterial: 'glass', tint: true })
      expect(theme.link.color).toBe('color(display-p3 0.78 0.16 0.16)')
      expect(theme.canvas.backgroundColor.includes(' / ')).toBe(style === 'glass')
    }
  })
})
