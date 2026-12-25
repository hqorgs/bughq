import { defineValidator } from '@stacksjs/validation'
import { isTrackerProvider } from '../Integrations/trackers'

/** An issue tracker bughq can link to. The list lives in app/Integrations/trackers.ts. */
export default defineValidator<unknown>({
  name: 'TrackerProvider',
  message: 'provider must be github, linear, or jira',
  runWhenEmpty: true,
  validate: value => isTrackerProvider(value) || 'provider must be github, linear, or jira',
})
