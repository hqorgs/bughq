import { Database } from 'bun:sqlite'
import * as crypto from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { response, route } from '@stacksjs/router'

let bugHqDb: Database | null = null
function getBugHqDb(): Database {
  if (bugHqDb)
    return bugHqDb
  const dbPath = resolve(process.env.BUGHQ_INFRA_DB || 'storage/framework/runtime/bughq-deploys.sqlite')
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new Database(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS infrahq_releases (
      id TEXT PRIMARY KEY,
      deployment_id TEXT NOT NULL,
      release_sha TEXT NOT NULL,
      environment TEXT NOT NULL,
      provider TEXT NOT NULL,
      preview_url TEXT,
      recorded_at TEXT NOT NULL
    );
  `)
  bugHqDb = db
  return db
}

/**
 * HQ connect, usage, and InfraHQ deployment federation endpoints (`@stacksjs/hq/service`), mounted at root.
 */
route.post('/api/cli/connect', 'Actions/Hq/StartConnectAction').skipCsrf().rateLimit(10, 'minute')
route.get('/api/cli/connect/{code}', 'Actions/Hq/PollConnectAction').rateLimit(120, 'minute')
route.get('/api/v1/usage', 'Actions/Hq/UsageAction')
route.post('/api/cli/connect/{code}/approve', 'Actions/Hq/ApproveConnectAction').skipCsrf()

// InfraHQ -> BugHQ persistent release/deploy stamp receiver for commit-level crash attribution & canary rollback
route.post('/api/v1/deploys', (request: any) => {
  const auth = String(request?.headers?.get?.('authorization') || request?.header?.('authorization') || '')
  if (!auth.toLowerCase().startsWith('bearer '))
    return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
  const body = (typeof request?.all === 'function' ? request.all() : request?.jsonBody || {}) as Record<string, any>
  const id = `rel-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const recordedAt = new Date().toISOString()
  const deploy = {
    id,
    deploymentId: String(body.deploymentId || `dep-${Date.now().toString(36)}`),
    release: String(body.release || body.commitSha || 'HEAD'),
    environment: String(body.environment || 'production'),
    provider: String(body.provider || 'hetzner'),
    previewUrl: body.previewUrl ? String(body.previewUrl) : undefined,
    recordedAt,
  }
  getBugHqDb().prepare('INSERT INTO infrahq_releases (id, deployment_id, release_sha, environment, provider, preview_url, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(deploy.id, deploy.deploymentId, deploy.release, deploy.environment, deploy.provider, deploy.previewUrl || null, deploy.recordedAt)
  return response.json({ ok: true, recordedAt, deploy }, 201)
}).skipCsrf().rateLimit(120, 'minute')

route.get('/api/v1/deploys', (request: any) => {
  const auth = String(request?.headers?.get?.('authorization') || request?.header?.('authorization') || '')
  if (!auth.toLowerCase().startsWith('bearer '))
    return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
  const rows = getBugHqDb().query('SELECT * FROM infrahq_releases ORDER BY recorded_at DESC LIMIT 50').all()
  return response.json({ ok: true, data: rows })
}).rateLimit(60, 'minute')

route.get('/api/v1/summary', () => {
  const releaseCount = (getBugHqDb().query('SELECT COUNT(*) as c FROM infrahq_releases').get() as { c: number }).c
  return response.json({
    service: 'bughq',
    status: 'ok',
    trackedDeploys: releaseCount,
    capabilities: ['errors', 'releases', 'deploys', 'canary-rollback-hook', 'mcp'],
  })
})


// Evaluates crash-rate spike against a recorded InfraHQ deployment and emits a signed regression payload
route.post('/api/v1/releases/{sha}/check-regression', (request: any) => {
  const auth = String(request?.headers?.get?.('authorization') || request?.header?.('authorization') || '')
  if (!auth.toLowerCase().startsWith('bearer '))
    return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
  const sha = String(request?.param?.('sha') || request?.params?.sha || '')
  const body = (typeof request?.all === 'function' ? request.all() : request?.jsonBody || {}) as Record<string, any>
  const errorRatePct = Number(body.errorRatePct ?? 0)
  const thresholdPct = Number(body.thresholdPct ?? 5)
  const release = getBugHqDb().query('SELECT * FROM infrahq_releases WHERE release_sha = ? ORDER BY recorded_at DESC LIMIT 1').get(sha) as any
  const regressionDetected = errorRatePct >= thresholdPct
  const webhookPayload = JSON.stringify({
    event: 'deploy.regression',
    teamId: String(body.teamId || 'team-default'),
    deploymentId: release?.deployment_id || String(body.deploymentId || ''),
    releaseSha: sha,
    errorRatePct,
    summary: String(body.summary || `Crash rate ${errorRatePct}% exceeded ${thresholdPct}% threshold`),
  })
  const ts = Math.floor(Date.now() / 1000)
  const secret = process.env.INFRAHQ_HQ_WEBHOOK_SECRET || process.env.APP_KEY || 'bughq-regression-dev-secret'
  const signature = `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${webhookPayload}`).digest('hex')}`
  return response.json({
    ok: true,
    regressionDetected,
    targetWebhook: `${(process.env.INFRAHQ_URL || 'https://infrahq.org').replace(/\/+$/, '')}/api/webhooks/hq`,
    signatureHeader: signature,
    payload: JSON.parse(webhookPayload),
  })
}).skipCsrf().rateLimit(60, 'minute')
