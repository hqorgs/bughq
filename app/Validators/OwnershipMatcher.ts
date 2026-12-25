import { defineValidator } from '@stacksjs/validation'
import { isOwnershipMatcher } from '../Errors/workflow'

/**
 * What an ownership rule's pattern is matched against. Callers default an
 * omitted matcher to 'path' before checking, so a blank one is refused.
 */
export default defineValidator<string>({
  name: 'OwnershipMatcher',
  message: 'invalid matcher_type',
  runWhenEmpty: true,
  transform: value => String(value ?? ''),
  validate: value => isOwnershipMatcher(value) || 'invalid matcher_type',
})
