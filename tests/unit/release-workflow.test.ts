import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const workflow = Bun.YAML.parse(readFileSync(join(import.meta.dir, '../../.github/workflows/release.yml'), 'utf8')) as {
  jobs: Record<string, { 'runs-on': string }>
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
