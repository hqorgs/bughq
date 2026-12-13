import { describe, expect, it } from 'bun:test'
import {
  detectCodeLanguage,
  stackTraceToHtml,
  tokenizeCodeLine,
  tokenizeCodeSnippet,
  tokenizeDiffLines,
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

  it('detects Ruby, Java, C++, YAML, TOML, CSS and highlights Rust, Ruby, Zig, Swift stack traces and git diffs', () => {
    expect(detectCodeLanguage('app/controllers/orders.rb')).toBe('ruby')
    expect(detectCodeLanguage('Main.java')).toBe('java')
    expect(detectCodeLanguage('engine.cpp')).toBe('cpp')
    expect(detectCodeLanguage('deploy.yml')).toBe('yaml')
    expect(detectCodeLanguage('Cargo.toml')).toBe('toml')
    expect(detectCodeLanguage('styles.css')).toBe('css')

    const multiStack = [
      '   0: bughq_ingest::pipeline::store_event',
      '             at ./src/pipeline.rs:84:13',
      'app/controllers/orders_controller.rb:88:in `create\'',
      '/Users/chris/Code/Home/lang/src/http.zig:142:19: 0x104a1b2c0 in handleRequest (home)',
      '0   MyApp  0x0000000104a1b2c0 MyApp.OrderView.submit() + 120 (OrderView.swift:42)',
    ].join('\n')
    const lines = tokenizeStackTrace(multiStack)
    expect(lines.every(l => l.kind === 'app-frame')).toBe(true)
    expect(lines[0]?.tokens.some(t => t.text === 'bughq_ingest::pipeline::store_event' && t.kind === 'function')).toBe(true)
    expect(lines[1]?.tokens.some(t => t.text === ':84:13' && t.kind === 'location')).toBe(true)
    expect(lines[2]?.tokens.some(t => t.text === 'create' && t.kind === 'function')).toBe(true)
    expect(lines[3]?.tokens.some(t => t.text === 'handleRequest' && t.kind === 'function')).toBe(true)
    expect(lines[4]?.tokens.some(t => t.text === ':42' && t.kind === 'location')).toBe(true)

    const diff = tokenizeDiffLines([
      'diff --git a/app/Order.ts b/app/Order.ts',
      '@@ -10,3 +10,3 @@ export function charge()',
      '-  return total / 0',
      '+  return total / Math.max(1, count)',
      ' }',
    ].join('\n'))
    expect(diff.map(d => d.kind)).toEqual(['header', 'hunk', 'del', 'add', 'context'])
  })
})
