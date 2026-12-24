import { existsSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import type { AiCliTool } from '../../resources/functions/bughq-issues'
import {
  DEFAULT_ANTIGRAVITY_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_CODEX_MODEL,
  formatAiProviderDisplayName,
} from '../../resources/functions/bughq-issues'

export type AiCouncilProvider = AiCliTool
export type AiCouncilTurnRole = 'proposal' | 'review' | 'rebuttal' | 'consensus' | 'user'
export type AiCouncilVerdict = 'approve' | 'revise' | 'concern' | 'ready' | null
export type AiProviderMode = 'cli' | 'api' | 'app' | 'none'

export interface AiCouncilTurn {
  id: string
  round: number
  provider: AiCouncilProvider | 'user'
  providerLabel: string
  model: string
  role: AiCouncilTurnRole
  status: 'pending' | 'running' | 'done' | 'needs_input' | 'error'
  verdict: AiCouncilVerdict
  summary: string
  content: string
  durationMs: number
  error?: string
  prompt?: string
  createdAt: string
}

export interface AiCouncilSession {
  id: string
  issueId: string
  issueTitle: string
  cwd: string
  proposer: AiCouncilProvider
  reviewers: AiCouncilProvider[]
  participants: AiCouncilProvider[]
  models: Record<AiCouncilProvider, string>
  providerModes: Record<AiCouncilProvider, AiProviderMode>
  status: 'running' | 'waiting_for_member' | 'consensus' | 'cancelled' | 'error'
  currentRound: number
  maxRounds: number
  statusText: string
  turns: AiCouncilTurn[]
  consensusSummary: string
  startedAt: string
  updatedAt: string
}

export interface StartAiCouncilInput {
  issueId: string
  issueTitle: string
  contextPrompt: string
  localPath?: string
  allowedRoots?: string[]
  proposer?: AiCouncilProvider
  reviewers?: AiCouncilProvider[]
  models?: Partial<Record<AiCouncilProvider, string>>
  maxRounds?: number
  geminiApiKey?: string
}

export interface ProviderTurnExecutionResult {
  ok: boolean
  needsInput?: boolean
  content: string
  durationMs: number
  error?: string
}

export type CouncilTurnRunner = (input: {
  provider: AiCouncilProvider
  model: string
  prompt: string
  cwd: string
  signal: AbortSignal
  geminiApiKey?: string
}) => Promise<ProviderTurnExecutionResult>

const COUNCIL_TURN_TIMEOUT_MS = 90_000
const COUNCIL_MAX_OUTPUT_CHARS = 24_000
const COUNCIL_SESSION_CACHE_MAX = 12

function whichLocalBinary(name: string): string | null {
  const found = typeof Bun !== 'undefined' && typeof Bun.which === 'function' ? Bun.which(name) : null
  if (found)
    return found
  const home = homedir()
  const candidates = [
    join(home, '.local/bin', name),
    join(home, '.local/share/pantry/global/bin', name),
    join(home, '.bun/bin', name),
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate))
      return candidate
  }
  return null
}

function hasMacAppInstalled(appName: string): boolean {
  return existsSync(`/Applications/${appName}.app`) || existsSync(join(homedir(), 'Applications', `${appName}.app`))
}

export function detectAiProviderModes(geminiApiKey?: string): Record<AiCouncilProvider, AiProviderMode> {
  const apiKey = String(geminiApiKey || process.env.GEMINI_API_KEY || process.env.ANTIGRAVITY_API_KEY || '').trim()
  const agyMode: AiProviderMode = (whichLocalBinary('agy') || whichLocalBinary('gemini'))
    ? 'cli'
    : (apiKey ? 'api' : (hasMacAppInstalled('Antigravity') ? 'app' : 'none'))
  const claudeMode: AiProviderMode = whichLocalBinary('claude') ? 'cli' : 'none'
  const codexMode: AiProviderMode = whichLocalBinary('codex') ? 'cli' : 'none'
  return { agy: agyMode, claude: claudeMode, codex: codexMode }
}

function resolveCouncilCwd(localPath?: string, allowedRoots: string[] = []): string {
  const raw = String(localPath || '').trim()
  if (!raw)
    return homedir()
  const expanded = raw === '~' ? homedir() : (raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : resolve(raw))
  if (!existsSync(expanded))
    return homedir()
  try {
    const real = realpathSync(expanded)
    if (!statSync(real).isDirectory())
      return homedir()
    if (allowedRoots.length > 0) {
      const normalized = allowedRoots
        .map(r => (r === '~' ? homedir() : (r.startsWith('~/') ? join(homedir(), r.slice(2)) : resolve(r))))
        .filter(r => existsSync(r))
        .map((r) => {
          try { return realpathSync(r) } catch { return r }
        })
      const allowed = normalized.some(root => real === root || real.startsWith(`${root}/`))
      if (!allowed)
        return homedir()
    }
    return real
  }
  catch {
    return homedir()
  }
}

export function parseVerdictFromOutput(text: string, role: AiCouncilTurnRole): AiCouncilVerdict {
  const upper = text.toUpperCase()
  const match = upper.match(/VERDICT\s*:\s*(APPROVE|APPROVED|PASS|REVISE|NEEDS_CHANGES|CONCERN|REJECT|READY|CONSENSUS)/)
  if (match) {
    const token = match[1]
    if (token === 'APPROVE' || token === 'APPROVED' || token === 'PASS')
      return 'approve'
    if (token === 'REVISE' || token === 'NEEDS_CHANGES')
      return 'revise'
    if (token === 'CONCERN' || token === 'REJECT')
      return 'concern'
    if (token === 'READY' || token === 'CONSENSUS')
      return 'ready'
  }
  if (role === 'consensus' || role === 'rebuttal')
    return 'ready'
  return null
}

export function extractSummaryFromOutput(text: string): string {
  const clean = text.replace(/\r/g, '').trim()
  if (!clean)
    return ''
  const summaryMatch = clean.match(/(?:^|\n)(?:\*\*|##\s*)?SUMMARY(?:\*\*)?\s*:\s*([^\n]+)/i)
  if (summaryMatch?.[1])
    return summaryMatch[1].trim().slice(0, 240)
  for (const rawLine of clean.split('\n')) {
    const line = rawLine.replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim()
    if (!line || /^VERDICT\s*:/i.test(line) || /^```/.test(line))
      continue
    return line.slice(0, 240)
  }
  return clean.slice(0, 240)
}

function mapClaudeModelFlag(model: string): string {
  const m = String(model || '').toLowerCase()
  if (m.includes('haiku'))
    return 'haiku'
  if (m.includes('sonnet'))
    return 'sonnet'
  if (m.includes('opus'))
    return 'opus'
  return model || 'opus'
}

function mapGeminiApiModel(model: string): string {
  const m = String(model || '').trim()
  if (!m || m.startsWith('gemini-4-neon'))
    return 'gemini-2.5-pro'
  return m
}

async function spawnCliWithTimeout(input: {
  cmd: string[]
  cwd: string
  stdinText?: string
  timeoutMs: number
  signal: AbortSignal
}): Promise<{ code: number, stdout: string, stderr: string, timedOut: boolean, aborted: boolean }> {
  if (typeof Bun === 'undefined' || typeof Bun.spawn !== 'function')
    return { code: -1, stdout: '', stderr: 'Local process execution is unavailable in this runtime.', timedOut: false, aborted: false }
  if (input.signal.aborted)
    return { code: -1, stdout: '', stderr: 'Cancelled', timedOut: false, aborted: true }

  const proc = Bun.spawn(input.cmd, {
    cwd: input.cwd,
    stdin: input.stdinText !== undefined ? new TextEncoder().encode(input.stdinText) : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })

  let timedOut = false
  let aborted = false
  const killProc = () => {
    try { proc.kill('SIGKILL') } catch {}
  }
  const onAbort = () => {
    aborted = true
    killProc()
  }
  input.signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    killProc()
  }, input.timeoutMs)

  try {
    const [code, stdout, stderr] = await Promise.all([
      proc.exited,
      proc.stdout && typeof proc.stdout !== 'number' ? new Response(proc.stdout).text() : Promise.resolve(''),
      proc.stderr && typeof proc.stderr !== 'number' ? new Response(proc.stderr).text() : Promise.resolve(''),
    ])
    return { code, stdout, stderr, timedOut, aborted }
  }
  finally {
    clearTimeout(timer)
    input.signal.removeEventListener('abort', onAbort)
  }
}

async function runGeminiApiTurn(model: string, prompt: string, apiKey: string, signal: AbortSignal): Promise<ProviderTurnExecutionResult> {
  const t0 = performance.now()
  const apiModel = mapGeminiApiModel(model)
  const baseUrl = String(process.env.GEMINI_API_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '')
  const url = `${baseUrl}/models/${encodeURIComponent(apiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
      }),
      signal,
    })
    const body = await res.json().catch(() => null) as any
    if (!res.ok) {
      return {
        ok: false,
        content: '',
        durationMs: Math.round(performance.now() - t0),
        error: body?.error?.message || `Gemini API returned HTTP ${res.status}.`,
      }
    }
    const parts = body?.candidates?.[0]?.content?.parts
    const text = Array.isArray(parts)
      ? parts.map((p: any) => String(p?.text || '')).join('\n').trim()
      : ''
    if (!text) {
      return {
        ok: false,
        content: '',
        durationMs: Math.round(performance.now() - t0),
        error: 'Gemini API returned an empty response.',
      }
    }
    return {
      ok: true,
      content: text.slice(0, COUNCIL_MAX_OUTPUT_CHARS),
      durationMs: Math.round(performance.now() - t0),
    }
  }
  catch (err) {
    return {
      ok: false,
      content: '',
      durationMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : 'Gemini API request failed.',
    }
  }
}

export const defaultCouncilTurnRunner: CouncilTurnRunner = async ({ provider, model, prompt, cwd, signal, geminiApiKey }) => {
  const t0 = performance.now()

  if (provider === 'claude') {
    const bin = whichLocalBinary('claude')
    if (!bin)
      return { ok: false, content: '', durationMs: 0, error: 'Claude CLI not found on PATH.' }
    const modelFlag = mapClaudeModelFlag(model)
    const res = await spawnCliWithTimeout({
      cmd: [bin, '-p', '--output-format', 'text', '--permission-mode', 'plan', '--model', modelFlag, prompt],
      cwd,
      timeoutMs: COUNCIL_TURN_TIMEOUT_MS,
      signal,
    })
    const durationMs = Math.round(performance.now() - t0)
    const out = res.stdout.trim()
    const err = res.stderr.trim()
    if (res.aborted)
      return { ok: false, content: '', durationMs, error: 'Cancelled.' }
    if (res.timedOut)
      return { ok: false, content: '', durationMs, error: 'Claude timed out after 90s.' }
    if (res.code !== 0 || /not logged in/i.test(out)) {
      const hint = /not logged in/i.test(out || err)
        ? 'Claude CLI is not signed in. Run `claude /login` in your terminal to connect your Claude Max plan.'
        : (err || out || `Claude exited with code ${res.code}.`).slice(0, 260)
      return { ok: false, content: '', durationMs, error: hint }
    }
    return { ok: true, content: out.slice(0, COUNCIL_MAX_OUTPUT_CHARS), durationMs }
  }

  if (provider === 'codex') {
    const bin = whichLocalBinary('codex')
    if (!bin)
      return { ok: false, content: '', durationMs: 0, error: 'Codex CLI not found on PATH.' }
    const outFile = join(tmpdir(), `bughq-codex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.txt`)
    try {
      const cmd = [
        bin,
        'exec',
        '-s',
        'read-only',
        '--ephemeral',
        '--skip-git-repo-check',
        '--color',
        'never',
        '-C',
        cwd,
        '-o',
        outFile,
      ]
      if (model && model.trim())
        cmd.push('-m', model.trim())
      cmd.push('-')
      const res = await spawnCliWithTimeout({
        cmd,
        cwd,
        stdinText: prompt,
        timeoutMs: COUNCIL_TURN_TIMEOUT_MS,
        signal,
      })
      const durationMs = Math.round(performance.now() - t0)
      let content = ''
      if (existsSync(outFile)) {
        try { content = readFileSync(outFile, 'utf8').trim() } catch {}
      }
      if (!content)
        content = res.stdout.trim()
      if (res.aborted)
        return { ok: false, content: '', durationMs, error: 'Cancelled.' }
      if (res.timedOut)
        return { ok: false, content: '', durationMs, error: 'ChatGPT / Codex timed out after 90s.' }
      if (res.code !== 0 && !content) {
        const cleanErr = (res.stderr || res.stdout || `Codex exited with code ${res.code}.`)
          .split('\n')
          .filter(l => l.trim().length > 0)
          .slice(-2)
          .join(' ')
          .slice(0, 260)
        return { ok: false, content: '', durationMs, error: cleanErr }
      }
      return { ok: true, content: content.slice(0, COUNCIL_MAX_OUTPUT_CHARS), durationMs }
    }
    finally {
      try { rmSync(outFile, { force: true }) } catch {}
    }
  }

  // Google Gemini / Antigravity
  const agyBin = whichLocalBinary('agy')
  const geminiBin = whichLocalBinary('gemini')
  if (agyBin || geminiBin) {
    const bin = agyBin ?? geminiBin!
    const cmd = agyBin
      ? [bin, '--model', model || DEFAULT_ANTIGRAVITY_MODEL, prompt]
      : [bin, '-p', prompt, '-m', mapGeminiApiModel(model)]
    const res = await spawnCliWithTimeout({
      cmd,
      cwd,
      timeoutMs: COUNCIL_TURN_TIMEOUT_MS,
      signal,
    })
    const durationMs = Math.round(performance.now() - t0)
    const out = res.stdout.trim()
    if (res.aborted)
      return { ok: false, content: '', durationMs, error: 'Cancelled.' }
    if (res.timedOut)
      return { ok: false, content: '', durationMs, error: 'Gemini CLI timed out after 90s.' }
    if (res.code !== 0 || !out) {
      return { ok: false, content: '', durationMs, error: (res.stderr.trim() || out || `Gemini CLI exited with code ${res.code}.`).slice(0, 260) }
    }
    return { ok: true, content: out.slice(0, COUNCIL_MAX_OUTPUT_CHARS), durationMs }
  }

  const apiKey = String(geminiApiKey || process.env.GEMINI_API_KEY || process.env.ANTIGRAVITY_API_KEY || '').trim()
  if (apiKey)
    return runGeminiApiTurn(model, prompt, apiKey, signal)

  return {
    ok: false,
    needsInput: true,
    content: '',
    durationMs: 0,
    error: 'Antigravity is ready for interactive handoff. Send this prompt to Antigravity and paste Gemini\'s reply below, or add a Gemini API key / `gemini` CLI in Settings for automatic headless turns.',
  }
}

export function buildCouncilProposalPrompt(input: {
  contextPrompt: string
  proposer: AiCouncilProvider
  reviewers: AiCouncilProvider[]
}): string {
  const reviewerNames = input.reviewers.map(r => formatAiProviderDisplayName(r)).join(' and ')
  return [
    `You are ${formatAiProviderDisplayName(input.proposer)}, acting as Lead Architect in a multi-AI engineering council (with ${reviewerNames || 'peer reviewers'} reviewing your work).`,
    'Analyze the BugHQ production issue below and propose the cleanest, safest, most minimal resolution.',
    'Do NOT edit files yet. Produce a crisp, evidence-backed technical proposal so your peer reviewers can verify it.',
    '',
    input.contextPrompt,
    '',
    '## Required Response Format',
    'SUMMARY: <one concise sentence describing the root cause and fix>',
    'ROOT CAUSE: <exact mechanism referencing file:line>',
    'PROPOSED FIX: <exact code change or unified diff sketch>',
    'EDGE CASES & TESTS: <regression test plan and risks to verify>',
  ].join('\n')
}

export function buildCouncilReviewPrompt(input: {
  contextPrompt: string
  proposer: AiCouncilProvider
  reviewer: AiCouncilProvider
  proposalContent: string
  priorPeerNotes?: string
}): string {
  return [
    `You are ${formatAiProviderDisplayName(input.reviewer)}, acting as an independent senior peer reviewer in a multi-AI engineering council.`,
    `${formatAiProviderDisplayName(input.proposer)} proposed a fix for the BugHQ issue below. Critique it rigorously: check root cause accuracy, edge cases, regressions, concurrency/memory safety, and test coverage.`,
    'Be direct and specific. Reference file:line where relevant.',
    '',
    input.contextPrompt,
    '',
    `## ${formatAiProviderDisplayName(input.proposer)}'s Proposal`,
    input.proposalContent.slice(0, 8000),
    ...(input.priorPeerNotes ? ['', '## Additional Context', input.priorPeerNotes.slice(0, 3000)] : []),
    '',
    '## Required Response Format',
    'VERDICT: APPROVE | REVISE | CONCERN',
    'SUMMARY: <one concise sentence summarizing your verdict>',
    'FINDINGS: <concrete strengths, bugs, or missed edge cases>',
    'SUGGESTED CHANGES: <exact minimal adjustments, or "None" if approved>',
  ].join('\n')
}

export function buildCouncilConsensusPrompt(input: {
  contextPrompt: string
  proposer: AiCouncilProvider
  proposalContent: string
  reviews: Array<{ provider: AiCouncilProvider, verdict: AiCouncilVerdict, content: string }>
  userSteering?: string
}): string {
  const reviewBlocks = input.reviews.map(r => [
    `### Review from ${formatAiProviderDisplayName(r.provider)} (${(r.verdict || 'review').toUpperCase()})`,
    r.content.slice(0, 5000),
  ].join('\n')).join('\n\n')

  return [
    `You are ${formatAiProviderDisplayName(input.proposer)}, Lead Architect wrapping up the multi-AI engineering council.`,
    'Respond directly to each peer reviewer\'s feedback (adopt valid improvements, push back with reasoning where needed), and synthesize the final agreed implementation plan.',
    '',
    input.contextPrompt.slice(0, 6000),
    '',
    '## Your Initial Proposal',
    input.proposalContent.slice(0, 5000),
    '',
    '## Peer Reviews',
    reviewBlocks || '_No peer reviews received._',
    ...(input.userSteering ? ['', '## Developer Steering Note', input.userSteering] : []),
    '',
    '## Required Response Format',
    'VERDICT: READY',
    'SUMMARY: <one concise sentence stating the final agreed fix>',
    'CORRESPONDENCE: <point-by-point response to each peer reviewer>',
    'FINAL AGREED FIX: <exact files, concrete patch steps, and invariants>',
    'VERIFICATION: <focused tests and checks to run after applying>',
  ].join('\n')
}

interface InternalCouncilRecord {
  session: AiCouncilSession
  contextPrompt: string
  geminiApiKey?: string
  abort: AbortController
}

export function createAiCouncilManager(options?: {
  runner?: CouncilTurnRunner
  detectModes?: (geminiApiKey?: string) => Record<AiCouncilProvider, AiProviderMode>
}) {
  const runner = options?.runner ?? defaultCouncilTurnRunner
  const detectModes = options?.detectModes ?? detectAiProviderModes
  const records = new Map<string, InternalCouncilRecord>()

  function trimOldSessions(): void {
    while (records.size > COUNCIL_SESSION_CACHE_MAX) {
      const oldestKey = records.keys().next().value
      if (!oldestKey)
        break
      const rec = records.get(oldestKey)
      try { rec?.abort.abort() } catch {}
      records.delete(oldestKey)
    }
  }

  function makeTurnId(round: number, provider: string): string {
    return `turn-r${round}-${provider}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  }

  function touchSession(session: AiCouncilSession): void {
    session.updatedAt = new Date().toISOString()
  }

  function buildConsensusSummary(session: AiCouncilSession): string {
    const doneTurns = session.turns.filter(t => t.status === 'done')
    const latestFinal = [...doneTurns].reverse().find(t => t.role === 'consensus' || t.role === 'rebuttal')
    if (latestFinal?.content)
      return latestFinal.content
    const proposal = doneTurns.find(t => t.role === 'proposal')
    return proposal?.content || ''
  }

  async function runConsensusRound(rec: InternalCouncilRecord, userSteering?: string): Promise<void> {
    const { session, abort, contextPrompt, geminiApiKey } = rec
    if (abort.signal.aborted)
      return
    const proposalTurn = [...session.turns].reverse().find(t => (t.role === 'proposal' || t.role === 'consensus') && t.status === 'done')
    const reviewTurns = session.turns.filter(t => t.role === 'review' && t.status === 'done')
    if (!proposalTurn)
      return

    const round = Math.max(3, session.currentRound + 1)
    session.currentRound = round
    session.status = 'running'
    session.statusText = `Round ${round}/${Math.max(session.maxRounds, round)} · ${formatAiProviderDisplayName(session.proposer)} responding to peer reviews & finalizing consensus...`
    touchSession(session)

    const prompt = buildCouncilConsensusPrompt({
      contextPrompt,
      proposer: session.proposer,
      proposalContent: proposalTurn.content,
      reviews: reviewTurns.map(t => ({
        provider: t.provider as AiCouncilProvider,
        verdict: t.verdict,
        content: t.content,
      })),
      userSteering,
    })

    const turn: AiCouncilTurn = {
      id: makeTurnId(round, session.proposer),
      round,
      provider: session.proposer,
      providerLabel: formatAiProviderDisplayName(session.proposer),
      model: session.models[session.proposer],
      role: 'consensus',
      status: 'running',
      verdict: null,
      summary: '',
      content: '',
      durationMs: 0,
      prompt,
      createdAt: new Date().toISOString(),
    }
    session.turns.push(turn)
    touchSession(session)

    const res = await runner({
      provider: session.proposer,
      model: session.models[session.proposer],
      prompt,
      cwd: session.cwd,
      signal: abort.signal,
      geminiApiKey,
    })

    if (abort.signal.aborted) {
      turn.status = 'error'
      turn.error = 'Cancelled.'
      session.status = 'cancelled'
      session.statusText = 'Council cancelled.'
      touchSession(session)
      return
    }

    turn.durationMs = res.durationMs
    if (res.ok) {
      turn.status = 'done'
      turn.content = res.content
      turn.verdict = parseVerdictFromOutput(res.content, 'consensus')
      turn.summary = extractSummaryFromOutput(res.content)
      session.consensusSummary = buildConsensusSummary(session)
      session.status = 'consensus'
      session.statusText = `Consensus reached across ${new Set(session.turns.filter(t => t.status === 'done' && t.provider !== 'user').map(t => t.provider)).size} AI models.`
    }
    else if (res.needsInput) {
      turn.status = 'needs_input'
      turn.error = res.error
      session.status = 'waiting_for_member'
      session.statusText = `Waiting for ${turn.providerLabel} final synthesis (send to Antigravity or paste reply).`
    }
    else {
      turn.status = 'error'
      turn.error = res.error || 'Consensus turn failed.'
      session.consensusSummary = buildConsensusSummary(session)
      session.status = 'consensus'
      session.statusText = 'Peer reviews completed (final synthesis encountered an error).'
    }
    touchSession(session)
  }

  async function runReviewRound(rec: InternalCouncilRecord): Promise<void> {
    const { session, abort, contextPrompt, geminiApiKey } = rec
    if (abort.signal.aborted)
      return
    const proposalTurn = [...session.turns].reverse().find(t => t.role === 'proposal' && t.status === 'done')
    if (!proposalTurn)
      return

    session.currentRound = 2
    session.status = 'running'
    const reviewerLabels = session.reviewers.map(r => formatAiProviderDisplayName(r)).join(' & ')
    session.statusText = `Round 2/${session.maxRounds} · ${reviewerLabels} reviewing ${formatAiProviderDisplayName(session.proposer)}'s proposal...`
    touchSession(session)

    // Run up to 2 reviewers in parallel (bounded concurrency for 18 GB RAM safety).
    const reviewTurns: Array<{ reviewer: AiCouncilProvider, turn: AiCouncilTurn, prompt: string }> = session.reviewers.map((reviewer) => {
      const prompt = buildCouncilReviewPrompt({
        contextPrompt,
        proposer: session.proposer,
        reviewer,
        proposalContent: proposalTurn.content,
      })
      const turn: AiCouncilTurn = {
        id: makeTurnId(2, reviewer),
        round: 2,
        provider: reviewer,
        providerLabel: formatAiProviderDisplayName(reviewer),
        model: session.models[reviewer],
        role: 'review',
        status: 'running',
        verdict: null,
        summary: '',
        content: '',
        durationMs: 0,
        prompt,
        createdAt: new Date().toISOString(),
      }
      session.turns.push(turn)
      return { reviewer, turn, prompt }
    })
    touchSession(session)

    await Promise.all(reviewTurns.map(async ({ reviewer, turn, prompt }) => {
      const res = await runner({
        provider: reviewer,
        model: session.models[reviewer],
        prompt,
        cwd: session.cwd,
        signal: abort.signal,
        geminiApiKey,
      })
      if (abort.signal.aborted) {
        turn.status = 'error'
        turn.error = 'Cancelled.'
        return
      }
      turn.durationMs = res.durationMs
      if (res.ok) {
        turn.status = 'done'
        turn.content = res.content
        turn.verdict = parseVerdictFromOutput(res.content, 'review')
        turn.summary = extractSummaryFromOutput(res.content)
      }
      else if (res.needsInput) {
        turn.status = 'needs_input'
        turn.error = res.error
      }
      else {
        turn.status = 'error'
        turn.error = res.error || `${turn.providerLabel} review failed.`
      }
      touchSession(session)
    }))

    if (abort.signal.aborted) {
      session.status = 'cancelled'
      session.statusText = 'Council cancelled.'
      touchSession(session)
      return
    }

    const doneReviews = reviewTurns.filter(r => r.turn.status === 'done')
    const pendingInput = reviewTurns.find(r => r.turn.status === 'needs_input')
    if (session.maxRounds >= 3 && doneReviews.length > 0 && !pendingInput) {
      await runConsensusRound(rec)
    }
    else if (pendingInput && doneReviews.length === 0) {
      session.status = 'waiting_for_member'
      session.statusText = `Waiting for ${pendingInput.turn.providerLabel} review (open in Antigravity or paste reply).`
      touchSession(session)
    }
    else if (session.maxRounds >= 3 && doneReviews.length > 0) {
      // At least one live reviewer finished while another is interactive-bridge; synthesize now,
      // and the user can still paste the interactive member's reply anytime to trigger another round.
      await runConsensusRound(rec)
    }
    else {
      session.consensusSummary = buildConsensusSummary(session)
      session.status = 'consensus'
      session.statusText = 'Proposal ready (connect additional AI CLIs in Settings for automatic peer review).'
      touchSession(session)
    }
  }

  async function executeFromStart(rec: InternalCouncilRecord): Promise<void> {
    const { session, abort, contextPrompt, geminiApiKey } = rec
    const prompt = buildCouncilProposalPrompt({
      contextPrompt,
      proposer: session.proposer,
      reviewers: session.reviewers,
    })
    const proposalTurn: AiCouncilTurn = {
      id: makeTurnId(1, session.proposer),
      round: 1,
      provider: session.proposer,
      providerLabel: formatAiProviderDisplayName(session.proposer),
      model: session.models[session.proposer],
      role: 'proposal',
      status: 'running',
      verdict: null,
      summary: '',
      content: '',
      durationMs: 0,
      prompt,
      createdAt: new Date().toISOString(),
    }
    session.turns.push(proposalTurn)
    touchSession(session)

    const res = await runner({
      provider: session.proposer,
      model: session.models[session.proposer],
      prompt,
      cwd: session.cwd,
      signal: abort.signal,
      geminiApiKey,
    })

    if (abort.signal.aborted) {
      proposalTurn.status = 'error'
      proposalTurn.error = 'Cancelled.'
      session.status = 'cancelled'
      session.statusText = 'Council cancelled.'
      touchSession(session)
      return
    }

    proposalTurn.durationMs = res.durationMs
    if (res.ok) {
      proposalTurn.status = 'done'
      proposalTurn.content = res.content
      proposalTurn.summary = extractSummaryFromOutput(res.content)
      session.consensusSummary = buildConsensusSummary(session)
      touchSession(session)
      if (session.reviewers.length > 0)
        await runReviewRound(rec)
      else {
        session.status = 'consensus'
        session.statusText = `${proposalTurn.providerLabel} proposal ready.`
        touchSession(session)
      }
    }
    else if (res.needsInput) {
      proposalTurn.status = 'needs_input'
      proposalTurn.error = res.error
      session.status = 'waiting_for_member'
      session.statusText = `Waiting for ${proposalTurn.providerLabel} proposal (open in Antigravity or paste reply to start peer reviews).`
      touchSession(session)
    }
    else {
      proposalTurn.status = 'error'
      proposalTurn.error = res.error || `${proposalTurn.providerLabel} failed to draft proposal.`
      session.status = 'error'
      session.statusText = proposalTurn.error
      touchSession(session)
    }
  }

  function start(input: StartAiCouncilInput): AiCouncilSession {
    // Cancel any currently running session so we never stack heavy AI CLI subprocesses.
    for (const existing of records.values()) {
      if (existing.session.status === 'running') {
        existing.abort.abort()
        existing.session.status = 'cancelled'
        existing.session.statusText = 'Superseded by a new council session.'
        touchSession(existing.session)
      }
    }

    const modes = detectModes(input.geminiApiKey)
    const allProviders: AiCouncilProvider[] = ['agy', 'claude', 'codex']
    const requestedProposer = input.proposer && allProviders.includes(input.proposer) ? input.proposer : 'agy'
    const reviewers = (Array.isArray(input.reviewers) && input.reviewers.length > 0
      ? input.reviewers.filter((p): p is AiCouncilProvider => allProviders.includes(p) && p !== requestedProposer)
      : allProviders.filter(p => p !== requestedProposer))
    const participants: AiCouncilProvider[] = [requestedProposer, ...reviewers]
    const models: Record<AiCouncilProvider, string> = {
      agy: input.models?.agy || DEFAULT_ANTIGRAVITY_MODEL,
      claude: input.models?.claude || DEFAULT_CLAUDE_MODEL,
      codex: input.models?.codex || DEFAULT_CODEX_MODEL,
    }
    const maxRounds = Math.min(4, Math.max(2, Number(input.maxRounds) || 3))
    const nowIso = new Date().toISOString()
    const id = `council-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const session: AiCouncilSession = {
      id,
      issueId: String(input.issueId || ''),
      issueTitle: String(input.issueTitle || 'Issue'),
      cwd: resolveCouncilCwd(input.localPath, input.allowedRoots),
      proposer: requestedProposer,
      reviewers,
      participants,
      models,
      providerModes: modes,
      status: 'running',
      currentRound: 1,
      maxRounds,
      statusText: `Round 1/${maxRounds} · ${formatAiProviderDisplayName(requestedProposer)} drafting resolution proposal...`,
      turns: [],
      consensusSummary: '',
      startedAt: nowIso,
      updatedAt: nowIso,
    }

    const rec: InternalCouncilRecord = {
      session,
      contextPrompt: String(input.contextPrompt || '').trim(),
      geminiApiKey: input.geminiApiKey,
      abort: new AbortController(),
    }
    records.set(id, rec)
    trimOldSessions()

    void executeFromStart(rec).catch((err) => {
      session.status = 'error'
      session.statusText = err instanceof Error ? err.message : 'Council orchestration failed.'
      touchSession(session)
    })

    return session
  }

  function get(id: string): AiCouncilSession | null {
    return records.get(id)?.session ?? null
  }

  function submitReply(id: string, input: {
    turnId?: string
    provider?: AiCouncilProvider | 'user'
    content: string
  }): AiCouncilSession | null {
    const rec = records.get(id)
    if (!rec)
      return null
    const text = String(input.content || '').trim()
    if (!text)
      return rec.session

    const { session } = rec
    // Case 1: Filling in a waiting manual-bridge turn (e.g. Antigravity / Gemini reply)
    const targetTurn = input.turnId
      ? session.turns.find(t => t.id === input.turnId)
      : session.turns.find(t => t.status === 'needs_input' && (!input.provider || t.provider === input.provider))

    if (targetTurn && targetTurn.status === 'needs_input') {
      targetTurn.status = 'done'
      targetTurn.content = text.slice(0, COUNCIL_MAX_OUTPUT_CHARS)
      targetTurn.verdict = parseVerdictFromOutput(targetTurn.content, targetTurn.role)
      targetTurn.summary = extractSummaryFromOutput(targetTurn.content)
      targetTurn.error = undefined
      session.consensusSummary = buildConsensusSummary(session)
      touchSession(session)

      if (targetTurn.role === 'proposal') {
        void runReviewRound(rec)
      }
      else if (targetTurn.role === 'review') {
        void runConsensusRound(rec)
      }
      else {
        session.status = 'consensus'
        session.statusText = 'Consensus updated with team reply.'
        touchSession(session)
      }
      return session
    }

    // Case 2: Developer steering note -> trigger another live correspondence round!
    const nextRound = session.currentRound + 1
    session.turns.push({
      id: makeTurnId(nextRound, 'user'),
      round: nextRound,
      provider: 'user',
      providerLabel: 'You',
      model: 'Developer',
      role: 'user',
      status: 'done',
      verdict: null,
      summary: text.slice(0, 180),
      content: text.slice(0, 4000),
      durationMs: 0,
      createdAt: new Date().toISOString(),
    })
    touchSession(session)

    void runConsensusRound(rec, text)
    return session
  }

  function cancel(id: string): AiCouncilSession | null {
    const rec = records.get(id)
    if (!rec)
      return null
    rec.abort.abort()
    rec.session.status = 'cancelled'
    rec.session.statusText = 'Council cancelled.'
    touchSession(rec.session)
    return rec.session
  }

  return { start, get, submitReply, cancel }
}
