import { Action } from '@stacksjs/actions/runtime'
import { passwordResets } from '@stacksjs/auth'
import { response } from '@stacksjs/router'

export default new Action({
  name: 'ForgotPasswordAction',
  description: 'Trigger a password reset email with a uniform timing-safe response',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    const email = String(((request.jsonBody ?? {}) as Record<string, unknown>).email ?? '').trim().toLowerCase()
    const uniform = { success: true, message: 'If an account exists for that email, a reset link is on its way.' }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return response.json(uniform)

    passwordResets(email).sendEmail()
      .catch(err => console.error('[password/forgot] send failed:', err instanceof Error ? err.message : err))
    return response.json(uniform)
  },
})
