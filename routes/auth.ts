import { route } from '@stacksjs/router'

/**
 * Auth, password reset, two-factor enrollment, social sign-in, and Stripe billing.
 * Mounted at the root in `app/Routes.ts`.
 */
route.post('/login', 'Actions/Auth/LoginAction').skipCsrf().rateLimit(5, 'minute')
// The framework's RegisterAction. `honeypot:strict` runs ahead of it: the page
// sends the trap and timing fields (register.stx), and a link in the name is
// refused before an account is written or the welcome email goes out.
route.post('/register', 'Actions/Auth/RegisterAction').middleware('honeypot:strict').skipCsrf().rateLimit(3, 'minute')
route.post('/verify-two-factor-login', 'Actions/Auth/VerifyTwoFactorLoginAction').skipCsrf().rateLimit(10, 'minute')
route.post('/logout', 'Actions/Auth/LogoutAction').middleware('auth').skipCsrf()
route.get('/api/me', 'Actions/MeAction').skipCsrf()

route.post('/password/forgot', 'Actions/Auth/ForgotPasswordAction').skipCsrf().rateLimit(3, 'minute')
route.post('/password/reset', 'Actions/Password/PasswordResetAction').skipCsrf().rateLimit(5, 'minute')
route.post('/password/verify-token', 'Actions/Password/VerifyResetTokenAction').skipCsrf().rateLimit(10, 'minute')

route.post('/generate-two-factor-secret', 'Actions/Auth/GenerateTwoFactorSecretAction').middleware('auth').skipCsrf().rateLimit(10, 'minute')
route.post('/enable-two-factor', 'Actions/Auth/EnableTwoFactorAction').middleware('auth').skipCsrf().rateLimit(10, 'minute')
route.post('/disable-two-factor', 'Actions/Auth/DisableTwoFactorAction').middleware('auth').skipCsrf().rateLimit(10, 'minute')

route.get('/api/auth/{provider}/redirect', 'Actions/Auth/SocialRedirectAction').skipCsrf()
route.get('/api/auth/{provider}/callback', 'Actions/Auth/SocialCallbackAction').skipCsrf()

route.post('/payments/checkout', 'Actions/Payment/CreateCheckoutAction').middleware('auth').skipCsrf()
route.post('/webhooks/stripe', 'Actions/StripeWebhook').skipCsrf()
