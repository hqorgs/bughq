import type { BugIssue } from '../../resources/native/bug-client'
import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeIssue } from '../../resources/native/bug-client'
import { activeIssues, compactFilePath, countPriorities, countSeverities, filterIssues, formatCulpritDisplay, matchesStatusFilter, notResolvedIssues } from '../../resources/native/issue-filters'

function issue(id: string, status: string, level: string, title = `Issue ${id}`): BugIssue {
  return { ...normalizeIssue({ id, title, status, level: level || 'error' }), level }
}

const ISSUES = [
  issue('1', 'unresolved', 'error', 'RangeError: too deep'),
  issue('2', 'unresolved', 'fatal'),
  issue('3', 'snoozed', 'error'),
  issue('4', 'resolved', 'error'),
  issue('5', 'ignored', 'warning'),
  issue('6', 'unresolved', ''),
  issue('7', 'unresolved', 'info'),
  issue('8', 'unresolved', 'warning'),
]
const ids = (list: BugIssue[]) => list.map(item => item.id).join('')

describe('native issue filters', () => {
  it('keeps the matching issues for every status tab', () => {
    const by = (status: 'unresolved' | 'snoozed' | 'resolved' | 'ignored' | 'all') => ids(filterIssues(ISSUES, { status, level: 'all', query: '' }))
    expect(by('unresolved')).toBe('12678')
    expect(by('snoozed')).toBe('3')
    expect(by('resolved')).toBe('4')
    expect(by('ignored')).toBe('5')
    expect(by('all')).toBe('12345678')
  })

  it('combines status, level and search', () => {
    expect(ids(filterIssues(ISSUES, { status: 'unresolved', level: 'error', query: '' }))).toBe('1')
    expect(ids(filterIssues(ISSUES, { status: 'all', level: 'error', query: '' }))).toBe('134')
    expect(ids(filterIssues(ISSUES, { status: 'unresolved', level: 'all', query: 'too deep' }))).toBe('1')
    expect(ids(filterIssues(ISSUES, { status: 'all', level: 'all', query: 'level:fatal' }))).toBe('2')
  })

  it('counts open issues by severity and treats a missing level as an error', () => {
    expect(countSeverities(ISSUES)).toEqual({ total: 5, fatal: 1, error: 2, warning: 1, other: 1 })
    expect(countSeverities([])).toEqual({ total: 0, fatal: 0, error: 0, warning: 0, other: 0 })
  })

  it('picks the issues for bulk resolve and hotspots', () => {
    expect(ids(notResolvedIssues(ISSUES))).toBe('1235678')
    expect(ids(activeIssues(ISSUES))).toBe('123678')
    expect(matchesStatusFilter({ status: 'snoozed' }, 'unresolved')).toBe(false)
  })

  it('counts open issues by priority tier and formats long culprits cleanly', () => {
    const list = [
      { ...issue('1', 'unresolved', 'fatal'), priority: 'critical' as const },
      { ...issue('2', 'unresolved', 'error'), priority: 'high' as const },
      { ...issue('3', 'unresolved', 'warning'), priority: 'medium' as const },
      { ...issue('4', 'unresolved', 'info'), priority: 'low' as const },
      { ...issue('5', 'resolved', 'fatal'), priority: 'critical' as const },
    ]
    expect(countPriorities(list)).toEqual({ total: 4, critical: 1, high: 1, medium: 1, low: 1 })
    expect(compactFilePath('~/Code/stacks/storage/framework/core/api/src/resource.ts')).toBe('~/.../api/src/resource.ts')
    expect(compactFilePath('app/Actions/Order.ts')).toBe('app/Actions/Order.ts')
    expect(formatCulpritDisplay('resolveValue (~/Code/stacks/storage/framework/core/api/src/resource.ts:142)')).toEqual({
      symbol: 'resolveValue',
      location: '~/.../api/src/resource.ts:142',
      compact: 'resolveValue · ~/.../api/src/resource.ts:142',
    })
  })

  it('infers priority tiers when priority is omitted and handles culprit formatting edge cases', () => {
    const inferred = [
      { ...issue('1', 'unresolved', 'fatal'), priority: undefined },
      { ...issue('2', 'unresolved', 'error'), priority: undefined },
      { ...issue('3', 'unresolved', 'warning'), priority: undefined },
      { ...issue('4', 'snoozed', 'fatal'), priority: 'critical' as const },
      { ...issue('5', 'ignored', 'error'), priority: 'high' as const },
    ]
    expect(countPriorities(inferred)).toEqual({ total: 3, critical: 1, high: 1, medium: 1, low: 0 })

    expect(formatCulpritDisplay(null)).toEqual({ symbol: '', location: '', compact: '' })
    expect(formatCulpritDisplay('   ')).toEqual({ symbol: '', location: '', compact: '' })
    expect(formatCulpritDisplay('handleSubmit')).toEqual({ symbol: 'handleSubmit', location: '', compact: 'handleSubmit' })
    expect(formatCulpritDisplay('/Users/dev/Code/app/src/routes/api/v1/orders.ts')).toEqual({
      symbol: '.../api/v1/orders.ts',
      location: '',
      compact: '.../api/v1/orders.ts',
    })
    expect(formatCulpritDisplay(
      'renderCard (/Users/dev/Code/app/src/components/ui/Card.stx:28)',
      raw => raw.replace('/Users/dev', '~'),
    )).toEqual({
      symbol: 'renderCard',
      location: '~/.../components/ui/Card.stx:28',
      compact: 'renderCard · ~/.../components/ui/Card.stx:28',
    })
  })

  // Bun runs inline callbacks correctly, so only the source can show the shape
  // that breaks in the Mac app's own JavaScript engine.
  it('keeps status and level checks out of inline callbacks on the desktop screen', () => {
    const source = readFileSync(join(import.meta.dir, '../../resources/native/desktop/Main.stx'), 'utf8')
    expect(source).not.toMatch(/\.(?:filter|find|some|every|findIndex)\([^\n]*\.(?:status|level) [!=]== '/)
  })

  it('keeps desktop native screens free of em-dashes and separator en-dashes', () => {
    const screens = [
      '../../resources/native/desktop/Main.stx',
      '../../resources/native/desktop/Settings.stx',
      '../../resources/components/BugAiAssist.stx',
      '../../resources/components/BugIssueMeta.stx',
      '../../resources/components/BugSettingsGroup.stx',
      '../../resources/components/BugStackTrace.stx',
      '../../resources/components/BugStatusBadge.stx',
    ]
    for (const rel of screens) {
      const source = readFileSync(join(import.meta.dir, rel), 'utf8')
      expect(source).not.toMatch(/[—–]/)
    }
  })

  it('keeps the Issue Detail event stepper unclipped inside a flexible badge row', () => {
    const source = readFileSync(join(import.meta.dir, '../../resources/native/desktop/Main.stx'), 'utf8')
    const stepperLine = source.split('\n').find(line => line.includes('testID="event-stepper"'))
    expect(stepperLine).toBeDefined()
    expect(stepperLine).not.toContain('ml-[')
    expect(stepperLine).not.toContain('min-w-[70px]')
    expect(source).toContain('class="flex-1 flex-row flex-wrap gap-[6px] items-center min-w-0"')
  })

  it('keeps native Settings Rex-aligned, lazy-mounted, and free of per-dot NSView explosion', () => {
    const settings = readFileSync(join(import.meta.dir, '../../resources/native/desktop/Settings.stx'), 'utf8')
    expect(settings).toContain('@pane="onPaneChange($event)"')
    expect(settings).toContain(':if="visitedLightSwatches()"')
    expect(settings).toContain(':if="visitedDarkSwatches()"')
    expect(settings).toContain(':if="visitedInterface()"')
    expect(settings).toContain(':if="visitedTabs()"')
    expect(settings).toContain('testID="light-theme"')
    expect(settings).toContain('testID="dark-theme"')
    expect(settings).toContain('testID="preferred-editor"')
    expect(settings).toContain('testID="antigravity-model"')
    // ANSI dots must stay vectorized inside <svg> instead of mounting 328 individual <View> dots
    expect(settings).not.toContain(':for="(dot, di) in sw.ansi"')
    // Extended palette switch appears once in Palette Options rather than duplicated across Light/Dark
    expect(settings.match(/setting="extended-palette/g)?.length).toBe(1)
    // Keep currentPane synced with @pane and avoid hardcoding initialPane so deep links always win
    expect(settings).not.toContain('initialPane="workspaces"')
    expect(settings).toContain('currentPane.set(id)')
  })

  it('keeps Main.stx sparklines vectorized, Issues windowed, Quotas endpoint derived, and BugStackTrace compact', () => {
    const main = readFileSync(join(import.meta.dir, '../../resources/native/desktop/Main.stx'), 'utf8')
    const stack = readFileSync(join(import.meta.dir, '../../resources/components/BugStackTrace.stx'), 'utf8')
    const meta = readFileSync(join(import.meta.dir, '../../resources/components/BugIssueMeta.stx'), 'utf8')
    const assist = readFileSync(join(import.meta.dir, '../../resources/components/BugAiAssist.stx'), 'utf8')

    // Sparklines must stay vectorized inside <svg> instead of 12 <View> bars per row
    expect(main).not.toContain(':for="bar in issueRowMeta(')
    expect(main).toContain('sparkActivePath')
    // Issues list windows large datasets cleanly
    expect(main).toContain(':for="issue in visibleIssues()"')
    expect(main).toContain('testID="issues-load-more"')
    // Quotas Endpoint & Project uses derived label (no inline regex literal in :text)
    expect(main).toContain(':text="profileEndpointLabel()"')
    // BugStackTrace peeks cache synchronously, folds recursive frames, and keeps dir tightly joined to filename
    expect(stack).toContain('peekLocalSourceSnippet(')
    expect(stack).toContain('collapseRepeatedStackFrames(')
    expect(stack).not.toContain('class="flex-1 min-w-0 font-mono text-[10px]"')
    // BugAiAssist hydrates capabilities synchronously on frame 0 and wires 3-AI teamwork council
    expect(assist).toContain('loadCachedLocalCapabilities()')
    expect(assist).toContain('testID="ai-council-start"')
    expect(assist).toContain('testID="ai-council-panel"')
    expect(assist).toContain('testID="ai-council-apply"')
    expect(meta).toContain('groupNativeJsonRuns(')

    // Settings exposes model pickers for all 3 Max/Ultra AI integrations (Gemini, Claude, ChatGPT)
    const settings = readFileSync(join(import.meta.dir, '../../resources/native/desktop/Settings.stx'), 'utf8')
    expect(settings).toContain('testID="antigravity-model"')
    expect(settings).toContain('testID="claude-model"')
    expect(settings).toContain('testID="codex-model"')
    expect(settings).toContain('testID="settings-gemini-key-input"')
  })
})
