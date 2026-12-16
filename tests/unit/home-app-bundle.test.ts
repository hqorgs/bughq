import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  bundleForBunThinLauncher,
  bundleForHomeApp,
  compressHomeAppBundleZstd,
  ensurePackagedApiUrl,
  HOME_APP_ASSETS,
  HOME_APP_TAG,
  HOME_APP_VERSION,
  THIN_MACOS_LAUNCHER_C,
} from '../../scripts/home-app-bundle'

describe('home-app desktop bundler', () => {
  it('pins home-app v0.3.6 release assets with valid SHA-256 digests', () => {
    expect(HOME_APP_VERSION).toBe('0.3.6')
    expect(HOME_APP_TAG).toBe('home-app-v0.3.6')
    for (const target of ['darwin-arm64', 'linux-x64', 'windows-x64'] as const) {
      const asset = HOME_APP_ASSETS[target]
      expect(asset.url).toContain('home-app-v0.3.6')
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  it('routes Node builtins to __home_require and prunes heavy server packages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bughq-home-bundle-'))
    try {
      const entry = join(dir, 'entry.ts')
      writeFileSync(entry, [
        `import { join } from 'node:path'`,
        `import process from 'node:process'`,
        `import serverPkg from '@stacksjs/server'`,
        `console.log(join('a', 'b'), typeof process.exit, typeof serverPkg)`,
      ].join('\n'))

      const bundled = await bundleForHomeApp(entry, join(dir, 'BugHQ'), { minify: true })
      expect(bundled).toContain('__home_require')
      expect(bundled).toContain('"node:path"')
      expect(bundled).not.toContain('Bun.serve')

      const zst = compressHomeAppBundleZstd(bundled)
      expect(zst.byteLength).toBeGreaterThan(20)
      expect(zst.byteLength).toBeLessThan(Buffer.byteLength(bundled))
      const roundTrip = new TextDecoder().decode(Bun.zstdDecompressSync(zst))
      expect(roundTrip).toBe(bundled)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('bundles BugHQ NativeAgent.ts cleanly and compactly for home-app', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bughq-native-agent-'))
    try {
      const entry = join(dir, 'agent.ts')
      const nativeAgentPath = join(process.cwd(), 'app/Desktop/NativeAgent.ts')
      writeFileSync(entry, [
        `import handler from ${JSON.stringify(nativeAgentPath)}`,
        `if (typeof handler !== 'function') throw new Error('Expected handler function')`,
      ].join('\n'))
      const bundled = await bundleForHomeApp(entry, join(dir, 'BugHQ'), { minify: true })
      const zst = compressHomeAppBundleZstd(bundled)
      expect(Buffer.byteLength(bundled)).toBeLessThan(120 * 1024)
      expect(zst.byteLength).toBeLessThan(40 * 1024)
      const decoded = readFileSync(nativeAgentPath, 'utf8')
      expect(decoded).toContain('createNativeDesktopAgentHandler')
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('provides a non-overwriting thin macOS launcher, apiUrl injector, and Bun thin bundler fallback', async () => {
    expect(THIN_MACOS_LAUNCHER_C).toContain('setenv("STACKS_DESKTOP_AGENT_MANIFEST", manifest_json, 0)')
    expect(THIN_MACOS_LAUNCHER_C).toContain('Resources/agent.js')
    expect(THIN_MACOS_LAUNCHER_C).toContain('execv(bun_path, child_argv)')

    const dir = mkdtempSync(join(tmpdir(), 'bughq-thin-fallback-'))
    try {
      const craftAppPath = join(dir, 'craft-app.json')
      writeFileSync(craftAppPath, JSON.stringify({ title: 'BugHQ', route: 'Main' }))
      expect(ensurePackagedApiUrl(craftAppPath, 47901)).toBe(true)
      expect(ensurePackagedApiUrl(craftAppPath, 47901)).toBe(false)
      const updated = JSON.parse(readFileSync(craftAppPath, 'utf8')) as { apiUrl?: string }
      expect(updated.apiUrl).toBe('http://127.0.0.1:47901')

      const entry = join(dir, 'agent.ts')
      const nativeAgentPath = join(process.cwd(), 'app/Desktop/NativeAgent.ts')
      writeFileSync(entry, [
        `import handler from ${JSON.stringify(nativeAgentPath)}`,
        `export default handler`,
      ].join('\n'))
      const thinJs = await bundleForBunThinLauncher(entry)
      expect(Buffer.byteLength(thinJs)).toBeGreaterThan(200)
      expect(Buffer.byteLength(thinJs)).toBeLessThan(120 * 1024)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
