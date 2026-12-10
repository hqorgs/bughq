import assert from 'node:assert/strict'
import type { Workload } from './run'

export async function workloads(root: string): Promise<Workload[]> {
  const { fingerprint } = await import(`${root}/app/Errors/fingerprint.ts`)
  const errors = Array.from({ length: 250 }, (_, n) => [`user ${n} missing`, `Error: failed\n    at handler (app/api/users.ts:${n + 1}:8)\n    at dispatch (node:internal/server:12:2)`])
  const run = () => errors.map(([message, stack]) => fingerprint('TypeError', message, stack))
  return [{ name: 'fingerprint 250 error stacks', run, verify: () => {
    const values = run()
    assert.equal(values.length, 250)
    assert.match(values[0], /^[a-f0-9]{32}$/)
    assert.equal(new Set(values).size, 1)
  } }]
}
