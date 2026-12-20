import { describe, expect, it } from 'bun:test'
import { issueTagFilterSql, parseIssueTagFilter } from '../../app/Errors/tag-filter'

describe('issues list tag filter (#61)', () => {
  it('reads key:value with a 14 day window by default', () => {
    expect(parseIssueTagFilter({ tag: 'team:42' })).toEqual({ key: 'team', value: '42', days: 14 })
  })

  it('keeps colons after the first in the value', () => {
    expect(parseIssueTagFilter({ tag: 'url.host:api.example.com:443' })).toEqual({ key: 'url.host', value: 'api.example.com:443', days: 14 })
  })

  it('takes since as days, between 1 and 90', () => {
    expect(parseIssueTagFilter({ tag: 'team:42', since: '30d' })?.days).toBe(30)
    expect(parseIssueTagFilter({ tag: 'team:42', since: '365d' })?.days).toBe(90)
    expect(parseIssueTagFilter({ tag: 'team:42', since: '0d' })?.days).toBe(1)
    expect(parseIssueTagFilter({ tag: 'team:42', since: 'week' })?.days).toBe(14)
  })

  it('ignores a missing, keyless, valueless or odd-keyed tag', () => {
    expect(parseIssueTagFilter(undefined)).toBeNull()
    expect(parseIssueTagFilter({})).toBeNull()
    expect(parseIssueTagFilter({ tag: 'team' })).toBeNull()
    expect(parseIssueTagFilter({ tag: ':42' })).toBeNull()
    expect(parseIssueTagFilter({ tag: 'team:' })).toBeNull()
    expect(parseIssueTagFilter({ tag: 'te am:42' })).toBeNull()
    expect(parseIssueTagFilter({ tag: `team:${'x'.repeat(201)}` })).toBeNull()
  })

  it('binds key, value and window as parameters numbered after the ones before it', () => {
    const sql = issueTagFilterSql({ key: 'team', value: `42' OR 1=1 --`, days: 7 }, 3)
    expect(sql.params).toEqual(['team', `42' OR 1=1 --`, 7])
    expect(sql.join).toContain(`->> $3::text) = $4::text`)
    expect(sql.join).toContain('make_interval(days => $5::int)')
    expect(sql.join).toContain('WHERE project_id = $1')
    expect(sql.join).not.toContain('42')
    expect(sql.columns).toBe(', tagged.tag_count, tagged.tag_last_seen')
  })
})
