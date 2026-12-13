import { describe, expect, it } from 'bun:test'
import {
  detectCodeLanguage,
  stackTraceToHtml,
  tokenizeCodeLine,
  tokenizeCodeSnippet,
  tokenizeJson,
  tokenizeStackTrace,
} from '../../resources/functions/bughq-highlight'

describe('shared BugHQ syntax highlighter', () => {
  it('detects languages from file extensions', () => {
    expect(detectCodeLanguage('app/Actions/Order.ts')).toBe('typescript')
    expect(detectCodeLanguage('CraftMacRenderer.swift')).toBe('swift')
    expect(detectCodeLanguage('resources/views/dashboard.stx')).toBe('html')
    expect(detectCodeLanguage('config/app.json')).toBe('json')
    expect(detectCodeLanguage('scripts/deploy.sh')).toBe('bash')
  })

  it('highlights TypeScript keywords, strings, numbers, comments, types, and functions', () => {
    const tokens = tokenizeCodeLine('const count: number = formatCount(42) // ok', 'typescript')
    expect(tokens.some(t => t.text === 'const' && t.kind === 'keyword')).toBe(true)
    expect(tokens.some(t => t.text === 'formatCount' && t.kind === 'function')).toBe(true)
    expect(tokens.some(t => t.text === '42' && t.kind === 'number')).toBe(true)
    expect(tokens.some(t => t.text === '// ok' && t.kind === 'comment')).toBe(true)
  })

  it('highlights JSON keys distinctly from string values and numbers', () => {
    const lines = tokenizeJson({ ok: true, count: 5, route: '/api/users' })
    const allTokens = lines.flatMap(l => l.tokens)
    expect(allTokens.some(t => t.text === '"route"' && t.kind === 'property')).toBe(true)
    expect(allTokens.some(t => t.text === '"/api/users"' && t.kind === 'string')).toBe(true)
    expect(allTokens.some(t => t.text === '5' && t.kind === 'number')).toBe(true)
    expect(allTokens.some(t => t.text === 'true' && t.kind === 'keyword')).toBe(true)
  })

  it('highlights stack trace headers, app frames, locations, causes, and dims vendor frames', () => {
    const stack = [
      'RangeError: Resource serialization exceeded the maximum depth',
      '    at resolveValue (~/Code/stacks/api/src/resource.ts:142:18)',
      '    at processTicks (node:internal/process/task_queues:95:5)',
      'Caused by: TypeError: circular ref',
    ].join('\n')

    const lines = tokenizeStackTrace(stack)
    expect(lines).toHaveLength(4)
    expect(lines[0]?.kind).toBe('header')
    expect(lines[0]?.tokens[0]).toMatchObject({ text: 'RangeError', kind: 'error' })
    expect(lines[1]?.kind).toBe('app-frame')
    expect(lines[1]?.tokens.some(t => t.text === 'resolveValue' && t.kind === 'function')).toBe(true)
    expect(lines[1]?.tokens.some(t => t.text === 'resource.ts' && t.kind === 'string')).toBe(true)
    expect(lines[1]?.tokens.some(t => t.text === ':142:18' && t.kind === 'location')).toBe(true)
    expect(lines[2]?.kind).toBe('vendor-frame')
    expect(lines[3]?.kind).toBe('cause')

    const html = stackTraceToHtml(stack)
    expect(html).toContain('tok-function')
    expect(html).toContain(':142:18')
    expect(html).not.toContain('<script')
  })

  it('marks the crashing line in code snippets', () => {
    const snippet = tokenizeCodeSnippet('const a = 1\nthrow new Error("boom")\nreturn a', 'typescript', 10, 11)
    expect(snippet[0]?.number).toBe(10)
    expect(snippet[1]?.number).toBe(11)
    expect(snippet[1]?.isError).toBe(true)
    expect(snippet[1]?.tokens.some(t => t.text === 'throw' && t.kind === 'keyword')).toBe(true)
  })
})
