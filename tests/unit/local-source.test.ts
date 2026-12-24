import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildAbsoluteEditorUri,
  detectLocalCapabilities,
  readGitBlameLine,
  readGitCommitDiff,
  readGitCommitDiffAsync,
  readGitFileContext,
  readGitFileRecentCommits,
  readLocalSourceSnippet,
  readLocalSourceSnippetAsync,
  resolveLocalSourceFile,
} from '../../app/Desktop/local-source'
import { createNativeDesktopAgentHandler, scanLocalProjectProfiles } from '../../app/Desktop/local-discovery'

const tempDirs: string[] = []
function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bughq-source-test-'))
  tempDirs.push(dir)
  mkdirSync(join(dir, 'app', 'Actions'), { recursive: true })
  writeFileSync(
    join(dir, 'app', 'Actions', 'Order.ts'),
    [
      'export function resolveOrder(input: any) {',
      '  if (!input) {',
      '    throw new TypeError("missing order")',
      '  }',
      '  return input.id',
      '}',
    ].join('\n'),
    'utf8',
  )
  writeFileSync(join(dir, '.env'), 'SECRET=topsecret\n', 'utf8')
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0)
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('local desktop source snippet reader and editor URI builder', () => {
  it('resolves relative and deployed suffix paths inside allowed roots and refuses .env or traversal', () => {
    const repo = makeTempRepo()

    const direct = resolveLocalSourceFile('app/Actions/Order.ts', repo, [repo])
    expect(direct).toEndWith('/app/Actions/Order.ts')

    const containerPath = resolveLocalSourceFile('/srv/bughq/app/Actions/Order.ts', repo, [repo])
    expect(containerPath).toEndWith('/app/Actions/Order.ts')

    expect(resolveLocalSourceFile('.env', repo, [repo])).toBeNull()
    expect(resolveLocalSourceFile('../../etc/passwd', repo, [repo])).toBeNull()
  })

  it('reads highlighted source lines centered on the crashing line and caches by mtime', async () => {
    const repo = makeTempRepo()
    const snippet = readLocalSourceSnippet({
      file: 'app/Actions/Order.ts',
      line: 3,
      localPath: repo,
      contextLines: 2,
      allowedRoots: [repo],
    })
    expect(snippet).not.toBeNull()
    expect(snippet?.language).toBe('typescript')
    expect(snippet?.line).toBe(3)
    expect(snippet?.startLine).toBe(1)
    expect(snippet?.lines.find(l => l.isError)?.number).toBe(3)
    expect(snippet?.lines.find(l => l.isError)?.tokens.some(t => t.text === 'throw' && t.kind === 'keyword')).toBe(true)

    // Repeat async call hits the shared mtime-validated cache immediately
    const asyncHit = await readLocalSourceSnippetAsync({
      file: 'app/Actions/Order.ts',
      line: 3,
      localPath: repo,
      contextLines: 2,
      allowedRoots: [repo],
    })
    expect(asyncHit).toBe(snippet)

    // Parallel async git snippet + commit diff on tracked repo file
    const repoRoot = process.cwd()
    const asyncRepo = await readLocalSourceSnippetAsync({
      file: 'app/Desktop/local-source.ts',
      line: 2,
      localPath: repoRoot,
      contextLines: 2,
      allowedRoots: [repoRoot],
    })
    expect(asyncRepo?.blame?.shortHash.length).toBeGreaterThanOrEqual(5)
    expect(asyncRepo?.git?.branch.length).toBeGreaterThan(0)
    const hash = asyncRepo?.blame?.hash ?? ''
    if (hash && !/^0+$/.test(hash)) {
      const asyncDiff = await readGitCommitDiffAsync({
        file: 'app/Desktop/local-source.ts',
        hash,
        localPath: repoRoot,
        allowedRoots: [repoRoot],
      })
      expect(asyncDiff?.lines.length).toBeGreaterThan(0)
    }
  })

  it('builds exact line:col editor URIs for Cursor, VS Code, Zed, and Antigravity', () => {
    expect(buildAbsoluteEditorUri('cursor', '/Users/chris/Code/app/Order.ts', 42, 12))
      .toBe('cursor://file/Users/chris/Code/app/Order.ts:42:12')
    expect(buildAbsoluteEditorUri('vscode', '/Users/chris/Code/app/Order.ts', 42))
      .toBe('vscode://file/Users/chris/Code/app/Order.ts:42')
    expect(buildAbsoluteEditorUri('zed', '/Users/chris/Code/app/Order.ts', 42))
      .toBe('zed://file/Users/chris/Code/app/Order.ts:42')
    expect(buildAbsoluteEditorUri('antigravity', '/Users/chris/Code/app/Order.ts', 42, 4))
      .toBe('antigravity://file/Users/chris/Code/app/Order.ts:42:4')
  })

  it('reads exact-line git blame suspect commit for tracked repository files', () => {
    const repoRoot = process.cwd()
    const snippet = readLocalSourceSnippet({
      file: 'app/Desktop/local-source.ts',
      line: 1,
      localPath: repoRoot,
      contextLines: 2,
      allowedRoots: [repoRoot],
    })
    expect(snippet?.blame).toBeTruthy()
    expect(snippet?.blame?.shortHash.length).toBeGreaterThanOrEqual(5)
    expect(snippet?.blame?.author.length).toBeGreaterThan(0)
    expect(snippet?.git?.branch.length).toBeGreaterThan(0)
    expect(typeof snippet?.git?.dirty).toBe('boolean')
    expect((snippet?.recentCommits?.length ?? 0)).toBeGreaterThan(0)
    expect(readGitFileRecentCommits('/nonexistent/file.ts')).toEqual([])
    expect(readGitBlameLine('/nonexistent/file.ts', 1)).toBeNull()
    expect(readGitFileContext('/nonexistent/file.ts')).toBeNull()

    const hash = snippet?.recentCommits?.[0]?.hash ?? snippet?.blame?.hash ?? ''
    if (hash && !/^0+$/.test(hash)) {
      const diff = readGitCommitDiff({
        file: 'app/Desktop/local-source.ts',
        hash,
        localPath: repoRoot,
        allowedRoots: [repoRoot],
      })
      expect(diff).not.toBeNull()
      expect(diff?.shortHash.length).toBe(7)
      expect(diff?.lines.length).toBeGreaterThan(0)
    }
    expect(readGitCommitDiff({ file: 'app/Desktop/local-source.ts', hash: 'not-a-hash', localPath: repoRoot, allowedRoots: [repoRoot] })).toBeNull()
  })

  it('never writes to the git index, so a stopped read cannot leave a lock behind', async () => {
    const repo = makeTempRepo()
    const git = (...args: string[]) => {
      const res = Bun.spawnSync(
        ['git', '-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
        { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' }, stdout: 'ignore', stderr: 'pipe' },
      )
      expect(res.stderr.toString()).toBe('')
      expect(res.exitCode).toBe(0)
    }
    git('init', '-q', '-b', 'main')
    git('add', 'app')
    git('commit', '-q', '-m', 'first')

    const file = join(repo, 'app/Actions/Order.ts')
    const index = () => readFileSync(join(repo, '.git/index')).toString('hex')
    /** A new file date makes a plain `git status` rewrite the index, which takes `index.lock`. */
    const redate = (seconds: number) => utimesSync(file, seconds, seconds)
    const before = index()

    redate(1_700_000_000)
    expect(readGitFileContext(file)).toEqual({ branch: 'main', dirty: false })
    expect(index()).toBe(before)

    redate(1_700_000_100)
    const snippet = await readLocalSourceSnippetAsync({ file: 'app/Actions/Order.ts', line: 3, localPath: repo, allowedRoots: [repo] })
    expect(snippet?.git).toEqual({ branch: 'main', dirty: false })
    expect(index()).toBe(before)

    writeFileSync(file, 'export const changed = true\n')
    expect(readGitFileContext(file)).toEqual({ branch: 'main', dirty: true })
  }, { retry: 3 }) // A busy machine can exceed the 250 ms git limit; a changed index fails every try.

  it('detects local editors, AI CLIs, and serves capabilities & persistent scan cache from desktop agent', async () => {
    const caps = detectLocalCapabilities()
    expect(Array.isArray(caps.editors)).toBe(true)
    expect(Array.isArray(caps.aiClis)).toBe(true)
    expect(['ghostty', 'warp', 'iterm', 'terminal']).toContain(caps.terminal)

    const dataDir = mkdtempSync(join(tmpdir(), 'bughq-agent-cache-'))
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

    const capRes = await handler(new Request('http://127.0.0.1:47901/__desktop/capabilities'))
    expect(capRes.status).toBe(200)
    const capBody = await capRes.json() as { terminal?: string }
    expect(typeof capBody.terminal).toBe('string')

    const badLaunch = await handler(new Request('http://127.0.0.1:47901/__desktop/ai/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'claude', prompt: '' }),
    }))
    expect(badLaunch.status).toBe(400)

    // Save + override localPath & triageToken persistently across snapshot rebuilds
    const saveRes = await handler(new Request('http://127.0.0.1:47901/__desktop/local-projects/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://bughq.org',
        project: 'demo-proj',
        readKey: 'bhq_read_demo',
        name: 'Demo',
      }),
    }))
    expect(saveRes.status).toBe(200)
    const savedBody = await saveRes.json() as { profile: { id: string } }
    const ovRes = await handler(new Request('http://127.0.0.1:47901/__desktop/local-projects/override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: savedBody.profile.id,
        localPath: process.cwd(),
        triageToken: 'pat_override_token',
      }),
    }))
    expect(ovRes.status).toBe(200)
    const ovBody = await ovRes.json() as { snapshot: { profiles: Array<{ id: string, localPath?: string, triageToken?: string }> } }
    const updated = ovBody.snapshot.profiles.find(p => p.id === savedBody.profile.id)
    expect(updated?.triageToken).toBe('pat_override_token')
    expect(updated?.localPath).toBeTruthy()
  })

  it('skips git repository interiors and *-worktrees pools during fast local project discovery', () => {
    const root = mkdtempSync(join(tmpdir(), 'bughq-fast-scan-'))
    tempDirs.push(root)

    // Real project repo with .git and .env at its root + nested subdir .env that should be skipped
    const realApp = join(root, 'my-app')
    mkdirSync(join(realApp, '.git'), { recursive: true })
    mkdirSync(join(realApp, 'nested', 'subapp'), { recursive: true })
    writeFileSync(join(realApp, '.env'), 'APP_NAME=My App\nBUGHQ_PROJECT_ID=my-app\nBUGHQ_READ_KEY=bhq_read_123\n')
    writeFileSync(join(realApp, 'nested', 'subapp', '.env'), 'BUGHQ_PROJECT_ID=should-skip\nBUGHQ_READ_KEY=bhq_read_skip\n')

    // Worktrees pool directory should be skipped completely
    const wtApp = join(root, 'foo-worktrees', 'branch-1')
    mkdirSync(wtApp, { recursive: true })
    writeFileSync(join(wtApp, '.env'), 'BUGHQ_PROJECT_ID=wt-skip\nBUGHQ_READ_KEY=bhq_read_wt\n')

    // Non-BugHQ repo should be fast-skipped without parsing errors
    const otherApp = join(root, 'other-app')
    mkdirSync(otherApp, { recursive: true })
    writeFileSync(join(otherApp, '.env'), 'APP_NAME=Other\nDATABASE_URL=sqlite://db\n')

    const found = scanLocalProjectProfiles({
      service: 'bughq',
      defaultUrl: 'https://bughq.org',
      defaultName: 'BugHQ',
      urlKeys: ['BUGHQ_URL'],
      readKeyKeys: ['BUGHQ_READ_KEY'],
      projectKeys: ['BUGHQ_PROJECT_ID'],
      requireProject: true,
    }, [root])

    expect(found.map(p => p.project)).toEqual(['my-app'])
    expect(found[0]?.name).toBe('My App')
  })
})
