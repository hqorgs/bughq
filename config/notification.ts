import type { NotificationConfig } from '@stacksjs/types'
import { env } from '@stacksjs/env'

/**
 * **Notification Configuration**
 *
 * This configuration defines all of your notification options. Because Stacks is fully-typed,
 * you may hover any of the options below and the definitions will be provided. In case
 * you have any questions, feel free to reach out via Discord or GitHub Discussions.
 */
export default {
  default: 'email',

  /**
   * **Alerts**
   *
   * Where operational alerts go: a failed backup or restore test, an alarm,
   * a budget crossing. `sendAlert()` from `@stacksjs/notifications` mails
   * `email` and posts to the `discord` webhook; the framework's own scheduled
   * backups and restore tests use it when they fail. Leave both empty and an
   * alert is only logged.
   */
  alerts: {
    email: env.ALERTS_EMAIL || '',
    discord: { webhookUrl: env.ALERTS_DISCORD_WEBHOOK_URL || '' },
  },
} satisfies NotificationConfig
