import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'

/**
 * The InfraHQ release stamps bughq records for commit-level crash
 * attribution. They live in their own SQLite file, apart from the app
 * database, so a deploy can be stamped even while the main database is busy.
 */
let infraDb: Database | null = null

export function infraReleasesDb(): Database {
  if (infraDb)
    return infraDb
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
  infraDb = db
  return db
}

/** True when the request carries an `Authorization: Bearer ...` header. */
export function hasBearerHeader(request: any): boolean {
  const auth = String(request?.headers?.get?.('authorization') || request?.header?.('authorization') || '')
  return auth.toLowerCase().startsWith('bearer ')
}

/** The request's merged input, however the router exposed it. */
export function requestInput(request: any): Record<string, any> {
  return (typeof request?.all === 'function' ? request.all() : request?.jsonBody || {}) as Record<string, any>
}

/** A JSON response that is never cached, as the provisioning endpoints send. */
export function noStoreJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
