/**
 * The health endpoint bughq exposes, registered via native `route.health()`.
 */
import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStacksRouter } from '@stacksjs/router'
import { checkReadiness, configuredHealthComponents, databaseHealthComponent, healthReportStatusCode } from '@stacksjs/router/health'

const ROOT = join(import.meta.dir, '../..')

describe('native route.health() for bughq', () => {
  it('registers /api/health, /api/health/live, /api/health/ready, and /health via route.health()', () => {
    const errorRoutes = readFileSync(join(ROOT, 'routes/errors.ts'), 'utf8')
    expect(errorRoutes).toContain('route.health({ app: \'bughq\', aliasPaths: [\'/health\'] })')
  })

  it('answers with app identity and no-store cache headers', async () => {
    const router = createStacksRouter()
    router.health({ app: 'bughq', aliasPaths: ['/health'] })

    const liveRes = await router.handleRequest(new Request('http://localhost/api/health/live'))
    expect(liveRes.status).toBe(200)
    expect(liveRes.headers.get('cache-control')).toBe('no-store')
    expect((await liveRes.json() as { app?: string }).app).toBe('bughq')

    const aliasRes = await router.handleRequest(new Request('http://localhost/health'))
    expect([200, 503]).toContain(aliasRes.status)
    expect(aliasRes.headers.get('cache-control')).toBe('no-store')
    expect((await aliasRes.json() as { app?: string }).app).toBe('bughq')
  })
})

// hqorgs/bughq#11: the endpoint used to answer a literal, 200 with the database
// unusable. route.health() serves /api/health from the readiness report, where
// the database is a required check, so losing it is critical and answers 503.
describe('/api/health when the database is down (#11)', () => {
  const down = { ...databaseHealthComponent, run: async () => { throw new Error('connection refused') } }

  it('the database is a required readiness check', () => {
    const database = configuredHealthComponents({}).find(c => c.name === 'database')
    expect(database?.required).toBe(true)
  })

  it('a failed database check makes the report critical and the answer 503', async () => {
    const report = await checkReadiness({ components: [down] })
    expect(report.status).toBe('critical')
    expect(report.services[0]).toMatchObject({ name: 'database', status: 'failing', required: true })
    expect(healthReportStatusCode(report)).toBe(503)
  })

  it('a slow database counts as down', async () => {
    const hung = { ...databaseHealthComponent, run: () => new Promise<void>(() => {}) }
    const report = await checkReadiness({ components: [hung], timeoutMs: 20 })
    expect(healthReportStatusCode(report)).toBe(503)
  })

  it('a healthy database answers 200', async () => {
    const up = { ...databaseHealthComponent, run: async () => {} }
    expect(healthReportStatusCode(await checkReadiness({ components: [up] }))).toBe(200)
  })
})
