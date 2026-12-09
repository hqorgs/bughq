import { db } from '@stacksjs/database'

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export function userEmail(user: any): string {
  return String(user?.email ?? '').trim().toLowerCase()
}

export async function issueAccess(user: any, issueId: string): Promise<any | null> {
  return (await db.unsafe(
    `SELECT i.id, i.project_id, p.repository, p.repository_branch,
            (p.owner_id = $2) AS is_owner
     FROM issues i JOIN projects p ON p.id = i.project_id
     WHERE i.id = $1 AND (
       p.owner_id = $2
       OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND lower(m.email) = $3)
     ) LIMIT 1`,
    [issueId, Number(user.id), userEmail(user)],
  ))?.[0] ?? null
}

export async function ownerProject(user: any, projectId: string): Promise<any | null> {
  return (await db.unsafe(
    'SELECT id, repository, repository_branch FROM projects WHERE id = $1 AND owner_id = $2 LIMIT 1',
    [projectId, Number(user.id)],
  ))?.[0] ?? null
}

function parseStored(value: unknown): unknown {
  if (!value || typeof value !== 'string') return value ?? null
  try { return JSON.parse(value) }
  catch { return null }
}

export function publicRun(run: any): any {
  if (!run) return null
  return {
    id: run.id,
    issue_id: run.issue_id,
    project_id: run.project_id,
    status: run.status,
    provider: run.provider,
    model: run.model,
    root_cause: run.root_cause,
    plan: parseStored(run.plan),
    changes: parseStored(run.changes),
    branch_name: run.branch_name,
    pr_url: run.pr_url,
    pr_number: run.pr_number,
    error: run.error,
    started_at: run.started_at,
    completed_at: run.completed_at,
    created_at: run.created_at,
    updated_at: run.updated_at,
  }
}

export async function latestRun(issueId: string): Promise<any | null> {
  return (await db.unsafe(
    'SELECT * FROM autofix_runs WHERE issue_id = $1 ORDER BY created_at DESC LIMIT 1',
    [issueId],
  ))?.[0] ?? null
}
