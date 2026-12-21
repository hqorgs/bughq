import { describe, expect, it } from 'bun:test'
import { quotaSummary } from '../../resources/native/desktop/quota'

describe('desktop quota display', () => {
  it('reports missing quota data independently of project health', () => {
    expect(quotaSummary()).toEqual({ value: 'Unavailable', summary: 'No quota reported', pct: null })
  })

  it('shows actual usage without inventing a percentage when the limit is unavailable', () => {
    for (const limit of [null, 0, Number.NaN])
      expect(quotaSummary({ label: 'Events', used: 14, limit })).toEqual({ value: '14', summary: 'Events · 14', pct: null })
  })

  it('reports actual quota utilization even above the limit', () => {
    expect(quotaSummary({ label: 'Events', used: 0, limit: 100 }).pct).toBe(0)
    expect(quotaSummary({ label: 'Events', used: 120, limit: 100 }).summary).toBe('120% used · 120 / 100')
  })
})
