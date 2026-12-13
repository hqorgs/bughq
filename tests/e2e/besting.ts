/**
 * Shared Besting E2E test helper bridge for BugHQ.
 *
 * Resolves the local `~/Code/Tools/besting` checkout when present (for live
 * upstream development), falling back to an installed `besting` package.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const localBestingPath = join(homedir(), 'Code/Tools/besting/packages/besting/src/index.ts')
const mod = existsSync(localBestingPath)
  ? await import(localBestingPath)
  : await import('besting')

export const { browse, browser, craft, findChrome, stacks, stx } = mod
export type {
  Browser,
  BrowserOptions,
  CompiledStxScreen,
  CraftAgentSession,
  CraftApp,
  CraftAppSnapshot,
  CraftNodeSnapshot,
  Page,
  StacksApp,
} from '../../../../Tools/besting/packages/besting/src/index'
