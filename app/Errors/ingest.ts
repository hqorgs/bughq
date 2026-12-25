/**
 * Ingest authorization for bughq.
 *
 * Error reports arrive from untrusted clients (the browser/server SDK), so the
 * ingest endpoint must tie every report to a known, active project that
 * presents that project's `ingest_key`. The key is public (it ships in client
 * code) - it is an identifier that is revocable and rotatable, not a secret.
 *
 * The policy is kept as a pure function so it can be unit-tested without a
 * database or a running server; the route does the IO (project lookup) and
 * delegates the decision here.
 */

export interface IngestProject {
  id: string
  ingest_key: string | null
  is_active: boolean | null
}

export type IngestAuth =
  | { ok: true }
  | { ok: false, status: number, error: string }

/**
 * Decide whether an ingest request is allowed.
 *
 * @param project the project row looked up by id (undefined if none matched)
 * @param providedKey the `X-BugHQ-Key` header (or body `key`) from the request
 */
export function authorizeIngest(
  project: IngestProject | undefined | null,
  providedKey: string | null | undefined,
): IngestAuth {
  if (!project)
    return { ok: false, status: 404, error: 'unknown project' }
  if (project.is_active === false)
    return { ok: false, status: 403, error: 'project inactive' }
  if (!project.ingest_key)
    return { ok: false, status: 403, error: 'project has no ingest key' }
  if (!providedKey || providedKey !== project.ingest_key)
    return { ok: false, status: 401, error: 'invalid ingest key' }
  return { ok: true }
}

/** Which credential an accepted report was sent with. */
export type ReportCredential = 'project' | 'browser'

export interface ReporterLookups<P extends IngestProject> {
  byId: (projectId: string) => Promise<P | null>
  byKey: (ingestKey: string) => Promise<P | null>
  /** The project a browser key reports for, or null when it is not a live one. */
  byBrowserKey: (key: string) => Promise<string | null>
}

export type Reporter<P extends IngestProject>
  = | { ok: true, project: P, credential: ReportCredential }
    | { ok: false, status: number, error: string }

/**
 * Which project a report belongs to, and which credential says so.
 *
 * Two are accepted: the project's ingest key, and a browser key, a project
 * token that can only report (`PROJECT_SCOPES.report`). A site that also
 * reports from its server gives pages a browser key, so what a visitor can
 * copy out of a page is neither the server's key nor able to spend the
 * server's share of the rate limit (`reportQuotaKey`), and can be revoked
 * without touching the server.
 *
 * The browser key is only looked up once the ingest key did not match, so an
 * ordinary report costs no extra query.
 */
export async function identifyReporter<P extends IngestProject>(
  requestedProject: string | null,
  providedKey: string | null,
  lookups: ReporterLookups<P>,
): Promise<Reporter<P>> {
  const project = requestedProject
    ? await lookups.byId(requestedProject)
    : providedKey ? await lookups.byKey(providedKey) : null
  const auth = authorizeIngest(project, providedKey)
  if (auth.ok)
    return { ok: true, project: project!, credential: 'project' }

  const reportsFor = providedKey ? await lookups.byBrowserKey(providedKey) : null
  if (!reportsFor || (requestedProject && requestedProject !== reportsFor))
    return auth
  const owned = project ?? await lookups.byId(reportsFor)
  if (!owned)
    return auth
  if (owned.is_active === false)
    return { ok: false, status: 403, error: 'project inactive' }
  return { ok: true, project: owned, credential: 'browser' }
}

/** The rate-limit window a report counts against: browsers never use up the server's. */
export function reportQuotaKey(projectId: string, credential: ReportCredential): string {
  return credential === 'browser' ? `proj-browser:${projectId}` : `proj:${projectId}`
}
