import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

interface Step { name?: string, if?: string, uses?: string, run?: string, env?: Record<string, string>, with?: Record<string, string> }

const workflow = Bun.YAML.parse(readFileSync(join(import.meta.dir, '../../.github/workflows/release.yml'), 'utf8')) as {
  jobs: Record<string, { 'runs-on': string, 'steps': Step[] }>
}

describe('the release workflow', () => {
  // App Store Connect refuses iOS uploads built with an older Xcode than 26
  // (https://developer.apple.com/news/upcoming-requirements/), and macOS 15
  // runners default to Xcode 16.4.
  test('iOS builds on a runner whose Xcode Apple still accepts', () => {
    const runner = workflow.jobs.ios!['runs-on']
    expect(runner).toMatch(/^macos-\d+$/)
    expect(Number(runner.slice('macos-'.length))).toBeGreaterThanOrEqual(26)
  })
})

describe('publishing to the Pantry registry', () => {
  const steps = workflow.jobs.macos!.steps
  const check = steps.find(step => step.name === 'Check that the Pantry registry has this version')

  async function runCheck(metadata: unknown) {
    const server = Bun.serve({ port: 0, fetch: () => Response.json(metadata) })
    const done = Bun.spawn(['bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', check!.run!], {
      env: { ...process.env, ...check!.env, VERSION: '1.1.0', REGISTRY: server.url.origin, ATTEMPTS: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const code = await done.exited
    await server.stop(true)
    return { code, log: await new Response(done.stdout).text() }
  }

  // The action once reported success without publishing (1.1.0 stayed off the registry).
  test('is checked right after it is published', () => {
    const published = steps.findIndex(step => step.with?.['release-pantry'] === 'true')
    expect(published).toBeGreaterThan(-1)
    expect(steps[published + 1]).toBe(check!)
    expect(check!.if).toBe(steps[published]!.if)
  })

  test('fails the release when the version is not there', async () => {
    const missing = await runCheck({ latestVersion: '1.0.0', versions: { '1.0.0': { platforms: { 'darwin-arm64': {} } } } })
    expect(missing.code).toBe(1)
    expect(missing.log).toContain('::error::')
    expect((await runCheck({ versions: { '1.1.0': { platforms: {} } } })).code).toBe(1)
  })

  test('passes when it is', async () => {
    expect((await runCheck({ versions: { '1.1.0': { platforms: { 'darwin-arm64': {} } } } })).code).toBe(0)
  })

  test('every step uses one version of the Pantry action', () => {
    const used = Object.values(workflow.jobs).flatMap(job => job.steps).map(step => step.uses).filter(uses => uses?.startsWith('pantry-pm/pantry/'))
    expect(new Set(used).size).toBe(1)
  })
})
