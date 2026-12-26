/**
 * Hands the keys that sign a release to the later steps of a GitHub job.
 * They are kept encrypted in `.env.production`, and DOTENV_PRIVATE_KEY_PRODUCTION opens it.
 *
 *   bun scripts/release-keys.ts macos|ios
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import process from 'node:process'
import { getEnv } from '@stacksjs/env'

/** Apple notarizes and takes uploads with these. */
const APP_STORE_CONNECT = [
  'APP_STORE_CONNECT_API_KEY_ID',
  'APP_STORE_CONNECT_ISSUER_ID',
  'APP_STORE_CONNECT_PRIVATE_KEY',
] as const

export const RELEASE_KEYS = {
  macos: [
    'DEVELOPER_ID_CERTIFICATE_BASE64',
    'APPLE_APP_CERTIFICATE_BASE64',
    'APPLE_INSTALLER_CERTIFICATE_BASE64',
    'APPLE_CERTIFICATE_PASSWORD',
    'APPLE_MACOS_PROVISIONING_PROFILE_BASE64',
    ...APP_STORE_CONNECT,
    'PANTRY_TOKEN',
  ],
  ios: [
    'APPLE_IOS_CERTIFICATE_BASE64',
    'APPLE_IOS_CERTIFICATE_PASSWORD',
    'APPLE_IOS_PROVISIONING_PROFILE_BASE64',
    ...APP_STORE_CONNECT,
  ],
} as const

export type ReleasePlatform = keyof typeof RELEASE_KEYS
type Values = Record<string, string>

export function readReleaseKeys(platform: ReleasePlatform, file = '.env.production', cwd?: string): Values {
  const all = getEnv(undefined, { file, cwd, format: 'json' })
  if (!all.success || !all.output)
    throw new Error(`${file} cannot be read. DOTENV_PRIVATE_KEY_PRODUCTION has to be the key in .env.keys.`)
  const values = JSON.parse(all.output) as Values
  const found: Values = {}
  for (const name of RELEASE_KEYS[platform]) {
    // A key that went through a dotenv file may have its line breaks written out.
    const value = values[name]?.replaceAll('\\n', '\n').trim()
    if (value?.startsWith('encrypted:'))
      throw new Error(`${name} in ${file} cannot be decrypted. DOTENV_PRIVATE_KEY_PRODUCTION has to be the key in .env.keys.`)
    if (value)
      found[name] = value
  }
  const missing = RELEASE_KEYS[platform].filter(name => !found[name])
  if (missing.length)
    throw new Error(`${file} has no ${missing.join(', ')}. Add each with: ./buddy env:set NAME --stdin --file .env.production`)
  return found
}

/** GitHub hides whole lines only, so each line of a key is hidden on its own. */
export function maskCommands(values: Values): string[] {
  return Object.values(values).flatMap(value => value.split(/\r?\n/)).filter(line => line.trim()).map(line => `::add-mask::${line}`)
}

export function outputLines(values: Values, boundary: string = randomUUID()): string {
  return Object.entries(values).map(([name, value]) => `${name}<<${boundary}\n${value}\n${boundary}\n`).join('')
}

if (import.meta.main) {
  try {
    const platform = process.argv[2] ?? ''
    if (!Object.hasOwn(RELEASE_KEYS, platform))
      throw new Error(`Say which keys to read: ${Object.keys(RELEASE_KEYS).join(' or ')}.`)
    const output = process.env.GITHUB_OUTPUT
    if (!output)
      throw new Error('GITHUB_OUTPUT is not set. This runs in a GitHub job.')
    const values = readReleaseKeys(platform as ReleasePlatform)
    for (const command of maskCommands(values))
      console.log(command)
    appendFileSync(output, outputLines(values))
    console.log(`Read from .env.production: ${Object.keys(values).join(', ')}`)
  }
  catch (error) {
    console.log(`::error::${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}
