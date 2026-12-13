/**
 * Server-side Releases, Commits, Deploys, and Suspect Commit matching.
 *
 * Mirrors Sentry's Releases + Commits + Deploys API so CI pipelines can
 * register commits and deploy environments, enabling server-side suspect
 * commit attribution across Web, macOS, and iOS even without a local git clone.
 */

import { parseStackTrace } from '../../resources/functions/bughq-issues'

export interface RegisteredCommit {
  sha: string
  authorName: string
  authorEmail?: string | null
  message: string
  files: string[]
  committedAt?: string | null
  releaseVersion?: string | null
}

export interface SuspectCommitMatch {
  sha: string
  shortSha: string
  authorName: string
  authorEmail?: string | null
  message: string
  matchedFiles: string[]
  score: number
  committedAt?: string | null
  releaseVersion?: string | null
}

function normalizePathSuffix(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^~\/+/, '')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '')
    .toLowerCase()
}

function pathsMatch(frameFile: string, commitFile: string): boolean {
  const a = normalizePathSuffix(frameFile)
  const b = normalizePathSuffix(commitFile)
  if (!a || !b)
    return false
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}

/**
 * Rank registered release commits against a stack trace's application frames
 * to identify the most likely suspect commit(s) server-side.
 */
export function findSuspectCommitsForStack(
  commits: RegisteredCommit[],
  stack: string | null | undefined,
  culprit?: string | null,
  limit = 5,
): SuspectCommitMatch[] {
  const groups = parseStackTrace(String(stack || ''))
  const appFiles: string[] = []
  for (const g of groups) {
    for (const f of g.frames) {
      if (f.isApp && f.file)
        appFiles.push(f.file)
    }
  }
  if (appFiles.length === 0 && culprit) {
    const m = String(culprit).match(/([~./a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,6})/)
    if (m?.[1])
      appFiles.push(m[1])
  }
  if (appFiles.length === 0 || commits.length === 0)
    return []

  const matches: SuspectCommitMatch[] = []
  for (const commit of commits) {
    const matchedFiles: string[] = []
    let score = 0
    for (let idx = 0; idx < appFiles.length; idx++) {
      const frameFile = appFiles[idx]!
      const hit = commit.files.find(cf => pathsMatch(frameFile, cf))
      if (hit) {
        if (!matchedFiles.includes(hit))
          matchedFiles.push(hit)
        // Top crashing frame weighs much more than deeper frames
        score += idx === 0 ? 10 : Math.max(2, 6 - idx)
      }
    }
    if (matchedFiles.length > 0) {
      matches.push({
        sha: commit.sha,
        shortSha: commit.sha.slice(0, 7),
        authorName: commit.authorName || 'Unknown',
        authorEmail: commit.authorEmail ?? null,
        message: commit.message,
        matchedFiles,
        score,
        committedAt: commit.committedAt ?? null,
        releaseVersion: commit.releaseVersion ?? null,
      })
    }
  }

  return matches
    .sort((a, b) => b.score - a.score || String(b.committedAt ?? '').localeCompare(String(a.committedAt ?? '')))
    .slice(0, limit)
}
