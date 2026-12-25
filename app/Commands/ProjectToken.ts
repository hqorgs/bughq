import { chmodSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { defineCommand, log } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { ExitCode } from '@stacksjs/types'
import { uploadTokenName } from '../Errors/uploadTokens'
import type { ProjectScope } from '../Support/project-tokens'
import { mintProjectToken, PROJECT_SCOPES, projectTokens, revokeProjectToken } from '../Support/project-tokens'

/**
 * Mint a project token from the server's shell.
 *
 * Settings mints the same tokens in a browser, which is no use to a release
 * pipeline being set up by a script: a build that needs BUGHQ_UPLOAD_TOKEN had
 * to wait for someone to click one out. This is that button as a command.
 *
 * `--out` writes the token to a file only its owner can read and prints
 * nothing of it, so it can be moved into a secret store without ever being on
 * a screen or in a shell history. Without `--out` it is printed once.
 *
 * `--list` and `--revoke` are how a browser key is replaced: Settings shows
 * upload tokens and read keys only.
 */
export default defineCommand({
  name: 'project:token <project>',
  description: 'Mint an upload token, read key or browser key for a project (by id)',
  options: {
    '--scope <scope>': { description: 'upload (debug files), read (issues) or browser (error reports from pages)', default: 'upload' },
    '--name <name>': { description: 'Label shown in the project settings', default: 'CI' },
    '--list': 'List the live tokens of this scope instead of minting one',
    '--revoke <id>': 'Revoke one token of this scope, by the id --list shows, instead of minting one',
    '--out <file>': 'Write the token to this file (mode 0600) instead of printing it',
  },
  async handle(options, project) {
    const scopes: Record<string, ProjectScope> = { read: PROJECT_SCOPES.read, upload: PROJECT_SCOPES.upload, browser: PROJECT_SCOPES.report }
    const scope = scopes[String(options.scope)]
    if (!scope) {
      log.error('--scope is upload, read or browser')
      process.exit(ExitCode.FatalError)
    }
    const found = await db.selectFrom('projects').select(['id', 'name']).where('id', '=', String(project)).executeTakeFirst()
    if (!found) {
      log.error(`No project with id ${project}`)
      process.exit(ExitCode.FatalError)
    }
    if (options.list) {
      for (const token of await projectTokens(String(found.id), scope))
        log.info(`${token.id}  ${token.name}  created ${token.created_at.slice(0, 10)}`)
      process.exit(ExitCode.Success)
    }
    if (options.revoke) {
      if (!(await revokeProjectToken(String(found.id), scope, options.revoke))) {
        log.error(`${found.name} has no live ${scope} token with id ${options.revoke}`)
        process.exit(ExitCode.FatalError)
      }
      log.success(`Token ${options.revoke} (${scope}) of ${found.name} is revoked`)
      process.exit(ExitCode.Success)
    }
    const created = await mintProjectToken(String(found.id), scope, uploadTokenName(options.name))
    if (options.out) {
      writeFileSync(options.out, created.token, { mode: 0o600 })
      chmodSync(options.out, 0o600)
      log.success(`Token ${created.id} (${scope}) for ${found.name} written to ${options.out}`)
    }
    else {
      // eslint-disable-next-line no-console
      console.log(created.token)
    }
    process.exit(ExitCode.Success)
  },
})
