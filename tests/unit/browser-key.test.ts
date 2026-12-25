import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { identifyReporter, reportQuotaKey } from '../../app/Errors/ingest'
import { isProjectToken, PROJECT_SCOPES, PROJECT_TOKEN_OWNER } from '../../app/Support/project-tokens'

const shop = { id: 'shop', ingest_key: 'server-key', is_active: true }
const blog = { id: 'blog', ingest_key: 'blog-key', is_active: true }

/** The two tables an ingest request consults, counting browser key lookups. */
function lookups(projects = [shop, blog], browserKeys: Record<string, string> = { 'page-key': 'shop' }) {
  const asked: string[] = []
  return {
    asked,
    byId: async (id: string) => projects.find(p => p.id === id) ?? null,
    byKey: async (key: string) => projects.find(p => p.ingest_key === key) ?? null,
    byBrowserKey: async (key: string) => {
      asked.push(key)
      return browserKeys[key] ?? null
    },
  }
}

describe('who sent a report', () => {
  test('the ingest key still reports as the project, without looking for a browser key', async () => {
    const db = lookups()
    expect(await identifyReporter('shop', 'server-key', db)).toEqual({ ok: true, project: shop, credential: 'project' })
    expect(await identifyReporter(null, 'server-key', db)).toEqual({ ok: true, project: shop, credential: 'project' })
    expect(db.asked).toEqual([])
  })

  test('a browser key reports for its own project, named or not', async () => {
    expect(await identifyReporter('shop', 'page-key', lookups())).toEqual({ ok: true, project: shop, credential: 'browser' })
    expect(await identifyReporter(null, 'page-key', lookups())).toEqual({ ok: true, project: shop, credential: 'browser' })
  })

  test('a browser key cannot report for another project', async () => {
    expect(await identifyReporter('blog', 'page-key', lookups())).toEqual({ ok: false, status: 401, error: 'invalid ingest key' })
  })

  test('a revoked or unknown key is refused as before', async () => {
    expect(await identifyReporter('shop', 'page-key', lookups([shop], {}))).toEqual({ ok: false, status: 401, error: 'invalid ingest key' })
    expect(await identifyReporter(null, 'nothing', lookups())).toEqual({ ok: false, status: 404, error: 'unknown project' })
    expect(await identifyReporter('shop', null, lookups())).toMatchObject({ ok: false, status: 401 })
  })

  test('an archived project takes reports from neither key', async () => {
    const archived = [{ ...shop, is_active: false }]
    expect(await identifyReporter('shop', 'server-key', lookups(archived))).toMatchObject({ ok: false, status: 403 })
    expect(await identifyReporter(null, 'page-key', lookups(archived))).toEqual({ ok: false, status: 403, error: 'project inactive' })
  })
})

describe('what a browser key can do', () => {
  const token = { id: 1, subjectType: PROJECT_TOKEN_OWNER, subjectId: 3, scopes: [PROJECT_SCOPES.report] }

  test('only report: it reads no issues and uploads no debug files', () => {
    expect(isProjectToken(token, PROJECT_SCOPES.report)).toBe(true)
    expect(isProjectToken(token, PROJECT_SCOPES.read)).toBe(false)
    expect(isProjectToken(token, PROJECT_SCOPES.upload)).toBe(false)
  })

  test('its reports count against a window of their own', () => {
    expect(reportQuotaKey('shop', 'browser')).not.toBe(reportQuotaKey('shop', 'project'))
  })

  test('both report endpoints use it, and deleting a project ends it', () => {
    const ingest = readFileSync(join(import.meta.dir, '../../app/Errors/http.ts'), 'utf8')
    expect(ingest.match(/await reporterOf\(requestedProject, providedKey\)/g)).toHaveLength(2)
    expect(ingest.match(/rateLimit\(reportQuotaKey\(projectId, reporter\.credential\)/g)).toHaveLength(2)
    expect(readFileSync(join(import.meta.dir, '../../app/Projects/http.ts'), 'utf8')).toContain('revokeProjectTokens(projectId, PROJECT_SCOPES.report)')
  })
})
