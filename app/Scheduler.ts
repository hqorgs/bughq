import process from 'node:process'
import { schedule } from '@stacksjs/scheduler'

/**
 * **Scheduler**
 *
 * Define your scheduled tasks here. Jobs, actions, and shell commands
 * can all be scheduled with a fluent, expressive API.
 *
 * @see https://docs.stacksjs.com/scheduling
 */
export default function () {
  // No recurring jobs currently scheduled; config/cloud.ts sets
  // `scheduler: false` so production does not keep an idle Bun scheduler
  // process (~143 MB RSS) resident for boilerplate jobs.
}

process.on('SIGINT', () => {
  schedule.gracefulShutdown().then(() => process.exit(0))
})
