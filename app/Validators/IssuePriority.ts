import { defineValidator } from '@stacksjs/validation'
import { isIssuePriority } from '../Errors/workflow'

/**
 * An issue's triage priority. The list lives with the rest of the workflow
 * rules in app/Errors/workflow.ts; this only puts it behind a validator name.
 * Matching is exact, and a blank or null priority is refused rather than
 * skipped, because a request that names the field means to set it.
 */
export default defineValidator<unknown>({
  name: 'IssuePriority',
  message: 'invalid priority (low, medium, high, critical)',
  runWhenEmpty: true,
  validate: value => isIssuePriority(value) || 'invalid priority (low, medium, high, critical)',
})
