import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { publishDesktopUpdate } from '@stacksjs/desktop-build/update-feed'
import { generateUpdateKeypair } from '@stacksjs/desktop-build/update-signing'
import { tsCloud } from '../../config/cloud'
import desktop from '../../config/desktop'

const root = mkdtempSync(join(tmpdir(), 'bughq-updates-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('the Mac app\'s update feed', () => {
  // Each deploy replaces /var/www/<site>/releases, and an update stored there would go with it.
  test('is stored outside the deployed releases, in one folder for every process', () => {
    const sites = tsCloud.sites as Record<string, { env?: Record<string, string> }>
    const folders = ['main', 'bughq-api'].map(name => sites[name]!.env!.STORAGE_ROOT)
    expect(new Set(folders).size).toBe(1)
    expect(folders[0]).toStartWith('/var/lib/')
  })

  test('answers with an update published to that folder', async () => {
    const artifact = join(root, 'BugHQ.zip')
    writeFileSync(artifact, 'an update')
    const updates = desktop.macos!.updates!
    const { privateKey } = generateUpdateKeypair('main')
    await publishDesktopUpdate({
      store: {
        read: async () => null,
        write: async (key, contents) => { await Bun.write(join(root, 'storage/app', key), contents) },
        publicUrl: async key => key,
      },
      platform: 'darwin',
      architecture: 'arm64',
      channel: updates.channel,
      feedUrl: updates.feedUrl,
      artifact,
      version: '9.9.9',
      sourceRevision: 'a'.repeat(40),
      keyId: 'main',
      privateKey,
    })

    // Its own process, with the config loaded as the server does: the folder is read once at startup.
    const ask = Bun.spawnSync([process.execPath, '-e', `
      await (await import('@stacksjs/config')).overridesReady
      const { answerUpdateFeed, answerUpdateArtifact } = await import('@stacksjs/desktop-build/update-feed')
      const feed = await answerUpdateFeed({ platform: 'darwin', architecture: 'arm64', currentVersion: '1.0.0' })
      const manifest = await feed.json()
      const [channel, target, version, file] = new URL(manifest.url).pathname.split('/files/')[1].split('/')
      const download = await answerUpdateArtifact({ channel, target, version, file })
      console.log('RESULT ' + JSON.stringify([feed.status, manifest.version, manifest.url, await download.text()]))
    `], { cwd: resolve(import.meta.dir, '../..'), env: { ...process.env, STORAGE_ROOT: root } })
    const line = ask.stdout.toString().split('\n').find(text => text.startsWith('RESULT '))
    expect(JSON.parse(line!.slice(7))).toEqual([
      200,
      '9.9.9',
      'https://bughq.org/api/updates/files/stable/darwin-arm64/9.9.9/BugHQ.zip',
      'an update',
    ])
  })
})
