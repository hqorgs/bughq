/**
 * Bidirectional Issue Tracker Sync for GitHub Issues, Linear, and Jira.
 *
 * Allows linking or creating tracker tickets from any BugHQ issue and handles
 * signed inbound webhooks to auto-resolve or reopen BugHQ issues when tickets
 * close or reopen in GitHub / Linear / Jira.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

export type TrackerProvider = 'github' | 'linear' | 'jira'

const VALID_PROVIDERS = new Set<TrackerProvider>(['github', 'linear', 'jira'])

export function isTrackerProvider(value: unknown): value is TrackerProvider {
  return typeof value === 'string' && VALID_PROVIDERS.has(value as TrackerProvider)
}

export interface ParsedTrackerWebhook {
  provider: TrackerProvider
  externalId: string
  externalKey?: string
  nextIssueStatus: 'resolved' | 'unresolved' | null
  ticketStatus: string
}

/** Verify GitHub (`sha256=...`) or Linear (`<hex>`) HMAC-SHA256 webhook signature. */
export function verifyTrackerWebhookSignature(
  provider: TrackerProvider,
  secret: string,
  rawBody: string,
  signatureHeader: string | null | undefined,
): boolean {
  if (!secret || !signatureHeader)
    return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  const provided = provider === 'github'
    ? signatureHeader.replace(/^sha256=/i, '').trim()
    : signatureHeader.trim()
  if (provided.length !== expected.length)
    return false
  try {
    return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
  }
  catch {
    return false
  }
}

/** Normalize an inbound GitHub, Linear, or Jira webhook payload into a BugHQ status transition. */
export function parseTrackerWebhook(provider: TrackerProvider, payload: Record<string, any>): ParsedTrackerWebhook | null {
  if (provider === 'github') {
    const action = String(payload?.action ?? '').toLowerCase()
    const issue = payload?.issue
    if (!issue?.id && !issue?.number)
      return null
    const externalId = String(issue.id ?? issue.number)
    const externalKey = issue.number ? `#${issue.number}` : undefined
    if (action === 'closed')
      return { provider, externalId, externalKey, nextIssueStatus: 'resolved', ticketStatus: 'closed' }
    if (action === 'reopened')
      return { provider, externalId, externalKey, nextIssueStatus: 'unresolved', ticketStatus: 'open' }
    return { provider, externalId, externalKey, nextIssueStatus: null, ticketStatus: String(issue.state ?? action) }
  }

  if (provider === 'linear') {
    const data = payload?.data
    if (!data?.id)
      return null
    const stateType = String(data?.state?.type ?? '').toLowerCase()
    const stateName = String(data?.state?.name ?? stateType).toLowerCase()
    const isDone = stateType === 'completed' || stateType === 'canceled' || stateName === 'done'
    const isOpen = stateType === 'started' || stateType === 'unstarted' || stateType === 'backlog'
    return {
      provider,
      externalId: String(data.id),
      externalKey: data.identifier ? String(data.identifier) : undefined,
      nextIssueStatus: isDone ? 'resolved' : (isOpen ? 'unresolved' : null),
      ticketStatus: stateName || stateType || 'updated',
    }
  }

  if (provider === 'jira') {
    const issue = payload?.issue
    if (!issue?.id && !issue?.key)
      return null
    const statusCat = String(issue?.fields?.status?.statusCategory?.key ?? '').toLowerCase()
    const statusName = String(issue?.fields?.status?.name ?? '').toLowerCase()
    const isDone = statusCat === 'done' || statusName === 'done' || statusName === 'closed' || statusName === 'resolved'
    const isOpen = statusCat === 'new' || statusCat === 'indeterminate'
    return {
      provider,
      externalId: String(issue.id ?? issue.key),
      externalKey: issue.key ? String(issue.key) : undefined,
      nextIssueStatus: isDone ? 'resolved' : (isOpen ? 'unresolved' : null),
      ticketStatus: statusName || statusCat || 'updated',
    }
  }

  return null
}
