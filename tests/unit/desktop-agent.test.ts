import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBugHqDesktopAgent } from '../../app/Desktop/Agent'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bughq-desktop-test-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length > 0)
    rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('BugHQ desktop agent', () => {
  it('verifies project + read key, saves 0600, aggregates issues, and loads issue detail', async () => {
    const dir = tempDir()
    const nowIso = new Date().toISOString()
    const agent = createBugHqDesktopAgent({
      dataDir: dir,
      env: {},
      stacksRegistryPath: join(dir, 'stacks-hq.json'),
      fetcher: (async (input: RequestInfo | URL) => {
        const u = String(input)
        if (u.endsWith('/api/v1/usage'))
          return new Response(JSON.stringify([{ meter: 'errors', used: 12, limit: 5000, period: 'month', state: 'ok' }]), { status: 200 })
        if (u.endsWith('/api/projects/stacks-56d0ce/issues')) {
          return new Response(JSON.stringify({
            issues: [
              { id: 'iss_1', title: 'Cannot read id of undefined', culprit: 'app/Actions/Order.ts', error_type: 'TypeError', level: 'error', status: 'unresolved', count: 14, first_seen: nowIso, last_seen: nowIso },
              { id: 'iss_2', title: 'Timeout connecting to cache', culprit: 'app/Cache/Redis.ts', error_type: 'TimeoutError', level: 'warning', status: 'resolved', count: 3, first_seen: nowIso, last_seen: nowIso },
            ],
          }), { status: 200 })
        }
        if (u.endsWith('/api/issues/iss_1')) {
          return new Response(JSON.stringify({
            issue: { id: 'iss_1', title: 'Cannot read id of undefined', culprit: 'app/Actions/Order.ts', error_type: 'TypeError', level: 'error', status: 'unresolved', count: 14 },
            events: [{ id: 'ev_1', environment: 'production', stack_trace: 'TypeError: Cannot read id\n  at Order.ts:42' }],
          }), { status: 200 })
        }
        return new Response('not found', { status: 404 })
      }) as typeof fetch,
    })

    const save = await agent.handle(new Request('http://127.0.0.1/__desktop/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://bughq.org', project: 'stacks-56d0ce', readKey: 'bhq_read_secret_1234567890' }),
    }))
    expect(save?.status).toBe(200)
    expect(statSync(join(dir, 'profiles.json')).mode & 0o777).toBe(0o600)

    agent.applyDeepLink('bughq://issues/iss_1')
    const intentRes = await (await agent.handle(new Request('http://127.0.0.1/__desktop/intent'))!).json() as any
    expect(intentRes.intent).toEqual({ tab: 'issues', resourceId: 'iss_1' })

    const overview = await (await agent.handle(new Request('http://127.0.0.1/__desktop/overview'))!).json() as any
    expect(overview.connected).toBe(true)
    expect(overview.counts.unresolved).toBe(1)
    expect(overview.counts.totalEvents).toBe(17)
    expect(overview.byErrorType[0].type).toBe('TypeError')

    const detail = await (await agent.handle(new Request('http://127.0.0.1/__desktop/issues/iss_1'))!).json() as any
    expect(detail.events).toHaveLength(1)
    expect(detail.events[0].stack_trace).toContain('Order.ts:42')
  })
})
