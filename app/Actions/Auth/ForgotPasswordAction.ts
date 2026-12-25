import { Action } from '@stacksjs/actions/runtime'
import { passwordResets } from '@stacksjs/auth'
import { response } from '@stacksjs/router'
import { checkInput } from '../../Support/action-input'

export default new Action({
  name: 'ForgotPasswordAction',
  description: 'Trigger a password reset email with a uniform timing-safe response',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    const uniform = { success: true, message: 'If an account exists for that email, a reset link is on its way.' }
    // A malformed address gets the same answer as an unknown one, so the
    // response never says which addresses have accounts.
    const input = await checkInput<{ email: string }>({ email: ((request.jsonBody ?? {}) as Record<string, unknown>).email }, { email: 'ContactEmail' })
    if (!input.ok)
      return response.json(uniform)
    const { email } = input.value

    passwordResets(email).sendEmail()
      .catch(err => console.error('[password/forgot] send failed:', err instanceof Error ? err.message : err))
    return response.json(uniform)
  },
})
