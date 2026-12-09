import { tokens } from '@stacksjs/auth'
import { isFullSession } from '../../Support/access'

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

export interface ListedToken {
  id: number
  name: string
  scopes: readonly string[]
  createdAt: Date
  expiresAt: Date | null
}

export function tokenView(token: ListedToken): { id: number, name: string, scopes: readonly string[], created_at: string, expires_at: string | null } {
  return {
    id: token.id,
    name: token.name,
    scopes: token.scopes,
    created_at: token.createdAt.toISOString(),
    expires_at: token.expiresAt ? token.expiresAt.toISOString() : null,
  }
}

export async function apiTokensOf(userId: number): Promise<ListedToken[]> {
  const now = Date.now()
  return (await tokens(userId))
    .filter(token => !isFullSession(token.scopes))
    .filter(token => token.expiresAt == null || token.expiresAt.getTime() > now)
}
