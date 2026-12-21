import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const projectRoot = resolve(import.meta.dir, '../..')

function trackedMigrationFiles(): string[] {
  const result = Bun.spawnSync({
    cmd: ['git', 'ls-files', 'database/migrations/*.sql'],
    cwd: projectRoot,
    stderr: 'pipe',
    stdout: 'pipe',
  })

  expect(result.exitCode).toBe(0)

  return result.stdout
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
}

describe('migration reproducibility', () => {
  test('preserves the original definitions of applied legacy migrations', () => {
    // Regeneration changed the indexes checked by migrate:status and folded
    // failed_attempts into 48 even though migration 55 adds it separately.
    const originals = {
      '0000000048-create-hq_connect_codes-table.sql': '27d301464e7cafffe65331843b4f4dbb096d87c1c30fc1a3c3387cb905239aee',
      '0000000058-create-alert-rules-releases-trackers.sql': 'adc61971992b8d1571eaed86497842d9765f969683016f1277860c59fcd669fe',
      '0000000059-create-performance-and-monitors-tables.sql': '8554fca9cab3ce601da631840379d54f899581ca6732f85865d2350ad615d9d1',
      '0000000060-create-replay-feedback-attachments-discover.sql': 'd6373c8c25eb1294c57a50898d5c5c4aeddb9cc917dc86b08877793fba284046',
    }

    for (const [name, checksum] of Object.entries(originals)) {
      const sql = readFileSync(resolve(projectRoot, 'database/migrations', name))
      expect(createHash('sha256').update(sql).digest('hex')).toBe(checksum)
    }
  })

  test('each committed migration number is unique', () => {
    const numbers = trackedMigrationFiles().map((file) => file.match(/\/(\d{10})-/)?.[1])

    expect(numbers.every(Boolean)).toBe(true)
    expect(new Set(numbers).size).toBe(numbers.length)
  })

  test('each table has exactly one committed CREATE migration', () => {
    const creators = new Map<string, string[]>()

    for (const file of trackedMigrationFiles()) {
      const sql = readFileSync(resolve(projectRoot, file), 'utf8')

      for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([a-zA-Z0-9_]+)/gi)) {
        const table = match[1]!.toLowerCase()
        creators.set(table, [...(creators.get(table) ?? []), file])
      }
    }

    const duplicates = [...creators]
      .filter(([, files]) => files.length > 1)
      .map(([table, files]) => ({ files, table }))

    expect(duplicates).toEqual([])
  })

  test('production applies committed migrations without generating files', () => {
    const workflow = readFileSync(resolve(projectRoot, '.github/workflows/deploy.yml'), 'utf8')

    expect(workflow).toMatch(/buddy\/dist\/cli\.js migrate --no-generate/)
  })
})
