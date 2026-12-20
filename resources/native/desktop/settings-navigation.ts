import type { SettingsTreeHost, SettingsTreeState } from '@stacksjs/components/settings'
import { SettingsWindowTree } from '@stacksjs/components/settings'
import { getInitialWindowParam, readCraftStorage, writeCraftStorage } from '../desktop-sync'

export const settingsPages = [
  { id: 'workspaces', label: 'Workspaces', icon: 'folder', keywords: 'projects switch local env stacks' },
  { id: 'connect', label: 'Connect', icon: 'key', keywords: 'sign in browser token api key host' },
  { id: 'discovery', label: 'Local Projects', icon: 'magnifyingglass', keywords: 'dotenv folders auto scan stacks' },
  { id: 'editor-ai', label: 'Editor & AI', icon: 'sparkles', keywords: 'zed cursor vscode antigravity neon gemini model ide custom' },
  { id: 'general', label: 'General', icon: 'gearshape', keywords: 'appearance themes refresh interval login startup about update software' },
]

// Use the same host contract as STX SettingsWindow, keeping native pane history,
// row search, highlighting and restoration independent of the window chrome.
export function mountSettings(root: unknown, wash: () => string, onState: (next: SettingsTreeState) => void) {
  const { stx } = globalThis as typeof globalThis & { stx: { _host: SettingsTreeHost } }
  return new SettingsWindowTree(stx._host, root, {
    initialPane: getInitialWindowParam('pane'),
    storageKey: 'bughq-settings',
    storage: { get: readCraftStorage, set: writeCraftStorage },
    wash,
  }, { onState })
}
