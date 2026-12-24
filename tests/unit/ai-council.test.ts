import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createAiCouncilManager,
  extractSummaryFromOutput,
  parseVerdictFromOutput,
} from '../../app/Desktop/ai-council'
import { createNativeDesktopAgentHandler } from '../../app/Desktop/local-discovery'
import { buildAiConsensusApplyPrompt } from '../../resources/functions/bughq-issues'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir)
      rmSync(dir, { recursive: true, force: true })
  }
})

async function waitForStatus(get: () => string | undefined, targets: string[], timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const s = get()
    if (s && targets.includes(s))
      return
    await Bun.sleep(10)
  }
  throw new Error(`Timed out waiting for status ${targets.join('|')}, got ${get()}`)
}

describe('multi-AI teamwork council (Gemini + Claude + ChatGPT)', () => {
  it('orchestrates a full 3-round Propose -> Parallel Peer Reviews -> Consensus correspondence', async () => {
    const seenPrompts: Array<{ provider: string, prompt: string }> = []
    const manager = createAiCouncilManager({
      detectModes: () => ({ agy: 'api', claude: 'cli', codex: 'cli' }),
      runner: async ({ provider, prompt }) => {
        seenPrompts.push({ provider, prompt })
        if (prompt.includes('acting as Lead Architect in a multi-AI engineering council')) {
          return {
            ok: true,
            durationMs: 120,
            content: 'SUMMARY: Guard recursive depth with a WeakSet cycle check.\nROOT CAUSE: resource.ts:325 recurses on cyclic object graphs.\nPROPOSED FIX: Track visited references in ancestors WeakSet.',
          }
        }
        if (provider === 'claude') {
          return {
            ok: true,
            durationMs: 150,
            content: 'VERDICT: REVISE\nSUMMARY: Also remove reference from WeakSet in finally so DAG siblings are not falsely pruned.\nFINDINGS: A shared non-cyclic sibling object would trigger false cycle detection unless deleted on unwind.',
          }
        }
        if (provider === 'codex') {
          return {
            ok: true,
            durationMs: 140,
            content: 'VERDICT: APPROVE\nSUMMARY: Cycle guard plus max-depth cap cleanly resolves RangeError.\nFINDINGS: Add unit test covering both cyclic and shared-reference DAG objects.',
          }
        }
        return {
          ok: true,
          durationMs: 110,
          content: 'VERDICT: READY\nSUMMARY: Adopted Claude\'s try/finally unwind and ChatGPT\'s DAG test case.\nCORRESPONDENCE: Agreed with Claude on unwinding ancestors; added ChatGPT\'s shared-ref test.',
        }
      },
    })

    const session = manager.start({
      issueId: 'iss_cycle',
      issueTitle: 'RangeError: Resource serialization exceeded the maximum depth',
      contextPrompt: 'Stack trace at resource.ts:325',
      proposer: 'agy',
      reviewers: ['claude', 'codex'],
      maxRounds: 3,
    })

    await waitForStatus(() => manager.get(session.id)?.status, ['consensus'])
    const done = manager.get(session.id)!
    expect(done.status).toBe('consensus')
    expect(done.turns).toHaveLength(4)
    expect(done.turns[0]?.role).toBe('proposal')
    expect(done.turns[0]?.provider).toBe('agy')
    expect(done.turns[1]?.role).toBe('review')
    expect(done.turns[1]?.verdict).toBe('revise')
    expect(done.turns[2]?.role).toBe('review')
    expect(done.turns[2]?.verdict).toBe('approve')
    expect(done.turns[3]?.role).toBe('consensus')
    expect(done.turns[3]?.verdict).toBe('ready')
    expect(done.consensusSummary).toContain('try/finally unwind')

    // Round 3 prompt must include BOTH Claude's and ChatGPT's peer review feedback
    const round3Prompt = seenPrompts[3]?.prompt || ''
    expect(round3Prompt).toContain('Review from Claude (REVISE)')
    expect(round3Prompt).toContain('Review from ChatGPT (APPROVE)')

    // Developer steering note triggers a follow-up correspondence round
    manager.submitReply(session.id, { provider: 'user', content: 'Keep max depth configurable via env var.' })
    await waitForStatus(() => manager.get(session.id)?.status, ['consensus'])
    const afterFollowUp = manager.get(session.id)!
    expect(afterFollowUp.turns.some(t => t.role === 'user' && t.content.includes('configurable'))).toBe(true)
    expect(afterFollowUp.turns.length).toBeGreaterThanOrEqual(6)

    // Consensus apply prompt preserves reviewer guardrails
    const applyPrompt = buildAiConsensusApplyPrompt({
      issueTitle: done.issueTitle,
      projectName: 'Stacks',
      localPath: '~/Code/stacks',
      consensusSummary: done.consensusSummary,
      turns: done.turns,
    })
    expect(applyPrompt).toContain('## Team Consensus Plan')
    expect(applyPrompt).toContain('Claude [REVISE]')
    expect(applyPrompt).toContain('ChatGPT [APPROVE]')
  })

  it('supports interactive Antigravity bridge when Gemini awaits manual paste and resumes peer reviews', async () => {
    const manager = createAiCouncilManager({
      detectModes: () => ({ agy: 'app', claude: 'cli', codex: 'cli' }),
      runner: async ({ provider }) => {
        if (provider === 'agy')
          return { ok: false, needsInput: true, content: '', durationMs: 0, error: 'Open Antigravity and paste reply.' }
        return {
          ok: true,
          durationMs: 80,
          content: 'VERDICT: APPROVE\nSUMMARY: Proposal looks clean and minimal.',
        }
      },
    })

    const session = manager.start({
      issueId: 'iss_bridge',
      issueTitle: 'TypeError: null deref',
      contextPrompt: 'Null check missing at handler.ts:42',
      proposer: 'agy',
      reviewers: ['claude', 'codex'],
      maxRounds: 3,
    })

    await waitForStatus(() => manager.get(session.id)?.status, ['waiting_for_member'])
    expect(manager.get(session.id)?.turns[0]?.status).toBe('needs_input')

    // Paste Gemini's proposal -> Claude & ChatGPT automatically review it!
    manager.submitReply(session.id, {
      provider: 'agy',
      content: 'SUMMARY: Guard null session before reading user.id.\nPROPOSED FIX: Return 401 when session is null.',
    })
    await waitForStatus(() => manager.get(session.id)?.status, ['waiting_for_member', 'consensus'])
    const updated = manager.get(session.id)!
    const reviews = updated.turns.filter(t => t.role === 'review' && t.status === 'done')
    expect(reviews).toHaveLength(2)
    expect(reviews.every(r => r.verdict === 'approve')).toBe(true)
  })

  it('parses structured verdicts, extracts clean summaries, and exposes council + secret Gemini key endpoints on the desktop agent', async () => {
    expect(parseVerdictFromOutput('VERDICT: NEEDS_CHANGES\nSUMMARY: Fix race.', 'review')).toBe('revise')
    expect(parseVerdictFromOutput('VERDICT: PASS\nSUMMARY: Ship it.', 'review')).toBe('approve')
    expect(parseVerdictFromOutput('VERDICT: CONCERN\nSUMMARY: Memory leak.', 'review')).toBe('concern')
    expect(extractSummaryFromOutput('VERDICT: APPROVE\nSUMMARY: Guard null pointer cleanly.\nMore details.')).toBe('Guard null pointer cleanly.')

    const dataDir = mkdtempSync(join(tmpdir(), 'bughq-council-agent-'))
    tempDirs.push(dataDir)
    const handler = createNativeDesktopAgentHandler({
      service: 'bughq',
      defaultUrl: 'https://bughq.org',
      defaultName: 'BugHQ',
      urlKeys: ['BUGHQ_URL'],
      readKeyKeys: ['BUGHQ_READ_KEY'],
      projectKeys: ['BUGHQ_PROJECT_ID'],
      requireProject: true,
    }, { dataDir, stacksRegistryPath: join(dataDir, 'missing.json') })

    // Saving Gemini API key marks geminiApiKeySet=true without leaking plaintext
    const setRes = await handler(new Request('http://127.0.0.1:47901/__desktop/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey: 'AIza-test-secret-key' }),
    }))
    expect(setRes.status).toBe(200)
    const setBody = await setRes.json() as { settings?: { geminiApiKeySet?: boolean, geminiApiKey?: string } }
    expect(setBody.settings?.geminiApiKeySet).toBe(true)
    expect(setBody.settings?.geminiApiKey).toBeUndefined()

    // Council validation rejects missing contextPrompt
    const badStart = await handler(new Request('http://127.0.0.1:47901/__desktop/ai/council/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueId: 'iss_1', contextPrompt: '' }),
    }))
    expect(badStart.status).toBe(400)

    const missingGet = await handler(new Request('http://127.0.0.1:47901/__desktop/ai/council/does-not-exist'))
    expect(missingGet.status).toBe(404)
  })
})
