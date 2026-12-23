import { afterEach, describe, expect, it } from 'bun:test'
import { getLaunchAtLogin, setLaunchAtLogin, setNativeAppearance } from '../../resources/native/desktop-sync'

const host = globalThis as Record<string, any>
const original = host.craft

afterEach(() => {
  host.craft = original
})

describe('native desktop host calls', () => {
  it('reads and flips launch at login through the host\'s launchAtLogin object', async () => {
    let enabled = false
    const state = () => ({ enabled, status: enabled ? 'enabled' : 'notRegistered', supported: true })
    host.craft = {
      desktop: {
        launchAtLogin: {
          get: async () => state(),
          set: async (next: boolean) => {
            enabled = next
            return state()
          },
        },
      },
    }

    expect(await getLaunchAtLogin()).toBe(false)
    expect(await setLaunchAtLogin(true)).toBe(true)
    expect(await getLaunchAtLogin()).toBe(true)
    expect(await setLaunchAtLogin(false)).toBe(false)
  })

  it('reports off while macOS still waits for approval, and off without a host', async () => {
    const pending = { enabled: false, status: 'requiresApproval', supported: true }
    host.craft = { desktop: { launchAtLogin: { get: async () => pending, set: async () => pending } } }
    expect(await setLaunchAtLogin(true)).toBe(false)

    host.craft = undefined
    expect(await getLaunchAtLogin()).toBe(false)
    expect(await setLaunchAtLogin(true)).toBe(false)
  })

  it('leaves the host appearance alone when it already matches', async () => {
    const sent: string[] = []
    host.craft = { desktop: { appearance: { get: async () => 'dark', set: async (mode: string) => sent.push(mode) } } }
    await setNativeAppearance('dark')
    expect(sent).toEqual([])
    await setNativeAppearance('system')
    expect(sent[0]).toBe('system')
  })
})
