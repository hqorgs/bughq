import { describe, expect, it } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  bundleForBunThinLauncher,
  bundleForHomeApp,
  compressHomeAppBundleZstd,
  ensurePackagedApiUrl,
  HOME_ASSETS,
  HOME_TAG,
  HOME_VERSION,
  resolveHomeRuntime,
  sha256File,
  THIN_MACOS_LAUNCHER_C,
} from '../../scripts/home-app-bundle'

describe('home desktop bundler', () => {
  it('pins the single home release with valid SHA-256 digests', () => {
    expect(HOME_TAG).toBe(`v${HOME_VERSION}`)
    for (const target of ['darwin-arm64', 'linux-x64', 'windows-x64'] as const) {
      const asset = HOME_ASSETS[target]
      expect(asset.url).toBe(`https://github.com/home-lang/home/releases/download/${HOME_TAG}/${asset.filename}`)
      expect(asset.filename).toStartWith(`home-${target}.`)
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  it('refuses a cached or downloaded archive that does not match its pinned digest', async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'bughq-home-cache-'))
    const archive = join(cacheDir, HOME_ASSETS['darwin-arm64'].filename)
    writeFileSync(archive, 'tampered')
    const realFetch = globalThis.fetch
    const requested: string[] = []
    globalThis.fetch = (async (url: string) => {
      requested.push(String(url))
      return new Response('also tampered')
    }) as unknown as typeof fetch
    try {
      await expect(resolveHomeRuntime('darwin-arm64', { cacheDir })).rejects.toThrow('SHA-256 mismatch')
      expect(requested).toEqual([HOME_ASSETS['darwin-arm64'].url])
      expect(existsSync(archive)).toBe(false)
      expect(readdirSync(cacheDir)).toEqual([])
    }
    finally {
      globalThis.fetch = realFetch
      rmSync(cacheDir, { recursive: true, force: true })
    }
  })

  it('unpacks the binary from both archive formats', async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'bughq-home-unpack-'))
    const saved = { ...HOME_ASSETS }
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('missing', { status: 404 })) as unknown as typeof fetch
    try {
      for (const target of ['darwin-arm64', 'windows-x64'] as const) {
        const asset = HOME_ASSETS[target]
        const source = mkdtempSync(join(cacheDir, 'source-'))
        writeFileSync(join(source, asset.binary), `binary for ${target}`)
        const archive = join(cacheDir, asset.filename)
        if (asset.filename.endsWith('.zip'))
          execFileSync('zip', ['-qj', archive, join(source, asset.binary)])
        else
          execFileSync('tar', ['-czf', archive, '-C', source, asset.binary])
        HOME_ASSETS[target] = { ...asset, sha256: sha256File(archive) }
        const binary = await resolveHomeRuntime(target, { cacheDir })
        expect(binary).toEndWith(target === 'windows-x64' ? 'home-windows-x64.exe' : 'home-darwin-arm64')
        expect(readFileSync(binary, 'utf8')).toBe(`binary for ${target}`)
      }
    }
    finally {
      Object.assign(HOME_ASSETS, saved)
      globalThis.fetch = realFetch
      rmSync(cacheDir, { recursive: true, force: true })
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

  it('bundles BugHQ NativeAgent.ts cleanly and compactly for home', async () => {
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
