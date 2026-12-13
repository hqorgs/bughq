import process from 'node:process'
import { schedule } from '@stacksjs/scheduler'
import { sweepCronMonitors } from './Monitors/monitors'

/**
 * **Scheduler**
 *
 * Define your scheduled tasks here. Jobs, actions, and shell commands
 * can all be scheduled with a fluent, expressive API.
 *
 * @see https://docs.stacksjs.com/scheduling
 */
export default function () {
  // Opt-in via BUGHQ_ENABLE_SCHEDULER=1 so low-RAM hosts can keep scheduler: false,
  // while full observability deploys sweep missed/timed-out Cron Monitors every minute.
  if (process.env.BUGHQ_ENABLE_SCHEDULER === '1') {
    schedule.call(async () => {
      await sweepCronMonitors()
    }).everyMinute()
  }
}

process.on('SIGINT', () => {
  schedule.gracefulShutdown().then(() => process.exit(0))
})
