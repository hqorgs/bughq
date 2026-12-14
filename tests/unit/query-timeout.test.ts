import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { withQueryTimeout } from '../../app/Support/query-timeout'

describe('server-rendered data', () => {
  test('cleanup preserves a loaded result and the original failure', async () => {
    const data = { id: 'project' }
    expect(await withQueryTimeout(Promise.resolve(data))).toBe(data)
    const error = new Error('query failed')
    await expect(withQueryTimeout(Promise.reject(error))).rejects.toBe(error)
  })

  test('a stalled query still reaches the error path', async () => {
    await expect(withQueryTimeout(new Promise<never>(() => {}), 10)).rejects.toThrow('Query timed out')
  })

  for (const view of ['dashboard', 'issue/[id]']) {
    test(`${view} runs the query deadline outside the client lifecycle`, () => {
      const source = readFileSync(new URL(`../../resources/views/${view}.stx`, import.meta.url), 'utf8')
      const server = source.split('</script>')[0] ?? ''
      expect(server).toContain('await withQueryTimeout(loadData())')
      expect(server).not.toMatch(/\buseTimeout\s*\(/)
    })
  }
})
