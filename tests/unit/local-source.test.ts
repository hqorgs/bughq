import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildAbsoluteEditorUri, readGitBlameLine, readLocalSourceSnippet, resolveLocalSourceFile } from '../../app/Desktop/local-source'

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

  it('reads highlighted source lines centered on the crashing line', () => {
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
    expect(readGitBlameLine('/nonexistent/file.ts', 1)).toBeNull()
  })
})
