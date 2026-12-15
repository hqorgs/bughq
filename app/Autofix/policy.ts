import process from 'node:process'
import aiConfig from '../../config/ai'

// A deployment token is shared by the server. Owning an unrelated BugHQ
// project must never confer access to the token's private repositories.
export function hosted(): boolean {
  return process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production'
}

export function githubToken(): string {
  return hosted() ? process.env.BUGHQ_AUTOFIX_GITHUB_TOKEN || '' : process.env.GITHUB_TOKEN || ''
}

function binding(projectId: string) {
  if (process.env.BUGHQ_AUTOFIX_ENABLED !== 'true') return null
  const [project, repo, base, ...extra] = (process.env.BUGHQ_AUTOFIX_TARGET || '').split(':')
  if (!project || project !== projectId || !repo || !base || extra.length) return null
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || /\s/.test(base)) return null
  return { repo, base }
}

export function approvedBase(projectId: string, repository: string): string | undefined {
  if (!hosted()) return undefined
  const target = binding(projectId)
  return target && target.repo.toLowerCase() === repository.toLowerCase() ? target.base : undefined
}

export function approvedTarget(projectId: string, repository: string, branch: string): boolean {
  return !hosted() || (!!branch && approvedBase(projectId, repository) === branch)
}

export function autofixUnavailable(projectId: string): string | null {
  if (!aiConfig.autofix.enabled || (hosted() && !binding(projectId))) return 'AI Autofix is disabled for this project.'
  if (!githubToken()) return 'GitHub access is not configured on the server.'
  const driver = aiConfig.default
  if (hosted() && driver === 'openai' && !process.env.BUGHQ_AUTOFIX_OPENAI_API_KEY)
    return 'The Autofix provider is not configured on the server.'
  if (driver !== 'ollama' && !aiConfig.drivers[driver]?.apiKey)
    return 'The Autofix provider is not configured on the server.'
  return null
}
