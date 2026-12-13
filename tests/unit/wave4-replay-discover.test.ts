import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analyzeReplayEvents,
  getBugHqBlobStorage,
  maskReplayEvents,
  sanitizeBlobFilename,
  storeAttachmentBlob,
} from '../../app/Replay/replay'
import {
  normalizeDiscoverDataset,
  resolveDiscoverGroupColumn,
  resolveDiscoverWindowSql,
  toSafeCsv,
} from '../../app/Discover/explorer'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0)
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave 4: Session Replay, Attachments via @stacksjs/storage, and Discover CSV/SQL safety', () => {
  it('masks sensitive inputs and detects rage clicks and dead clicks in replay segments', () => {
    const masked = maskReplayEvents([
      { type: 'input', timestamp: 100, target: 'input[name="password"]', value: 'supersecret' },
      { type: 'input', timestamp: 200, target: 'input[name="search"]', value: 'checkout' },
    ])
    expect(masked[0]?.value).toBe('[masked]')
    expect(masked[1]?.value).toBe('********')

    const metrics = analyzeReplayEvents([
      { type: 'click', timestamp: 1000, target: '#pay-btn' },
      { type: 'click', timestamp: 1300, target: '#pay-btn' },
      { type: 'click', timestamp: 1600, target: '#pay-btn' },
      { type: 'error', timestamp: 1700, message: 'TypeError' },
      { type: 'click', timestamp: 5000, target: '#help-link' },
      { type: 'navigation', timestamp: 5100, url: '/help' },
    ])
    expect(metrics.clickCount).toBe(4)
    expect(metrics.rageClicks).toBe(1)
    expect(metrics.deadClicks).toBe(3)
    expect(metrics.errorCount).toBe(1)
    expect(metrics.durationMs).toBe(4100)
  })

  it('stores and reads binary event attachments safely via @stacksjs/storage LocalStorageAdapter', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bughq-blobs-'))
    tempDirs.push(dir)
    const adapter = getBugHqBlobStorage(dir)
    const payload = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A])
    const stored = await storeAttachmentBlob('proj-1', '../../secret/crash shot.png', payload, adapter)
    expect(stored.safeFilename).toBe('crash_shot.png')
    expect(stored.byteSize).toBe(payload.byteLength)
    expect(stored.sha256).toHaveLength(64)
    expect(sanitizeBlobFilename('../../etc/passwd')).toBe('passwd')

    const readBack = await adapter.readToUint8Array(stored.storageKey)
    expect(new Uint8Array(readBack)).toEqual(payload)
  })

  it('validates Discover dataset/groupBy allowlists and exports formula-safe RFC-4180 CSV', () => {
    expect(normalizeDiscoverDataset('transactions')).toBe('transactions')
    expect(normalizeDiscoverDataset('invalid; DROP TABLE issues')).toBe('errors')
    expect(resolveDiscoverGroupColumn('errors', 'severity')).toBe('severity')
    expect(resolveDiscoverGroupColumn('errors', '1; DROP TABLE users')).toBeNull()
    expect(resolveDiscoverWindowSql('7d')).toBe('7 days')

    const csv = toSafeCsv([
      { title: '=CMD|calc', count: 5, env: 'prod,us' },
      { title: 'Normal "quoted" bug', count: 2, env: 'staging' },
    ])
    expect(csv).toContain(`'=CMD|calc,5,"prod,us"`)
    expect(csv).toContain('"Normal ""quoted"" bug",2,staging')
  })
})
