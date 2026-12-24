import { route } from '@stacksjs/router'

/**
 * Auth, password reset, two-factor enrollment, social sign-in, and Stripe billing.
 * Mounted at the root in `app/Routes.ts`.
 *
 * Sign-in, sign-up, the two-factor step and sign-out are the framework's own
 * actions, resolved by string from @stacksjs/defaults: this app keeps no copy
 * of LoginAction, RegisterAction, VerifyTwoFactorLoginAction or LogoutAction.
 * What they issue is decided in config/auth.ts: `browserSession` (a week, or
 * 30 days with "keep me signed in") and `cookie` (the HttpOnly `auth-token`
 * cookie every server-rendered page identifies the caller from). There is no
 * refresh exchange: the cookie IS the session.
 *
 * `.skipCsrf()` because the same-origin `fetch()` the sign-in and sign-up pages
 * make carries no CSRF token; the cookie is `SameSite=Lax`. User route files
 * load before the framework defaults, so these win on the duplicate method and
 * path, and keep their rate limits.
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

// Profile photo: upload, remove, and serve it back to its owner. Upload is a
// 256x256 crop the account page makes in the browser (app/Support/avatars.ts).
route.post('/api/me/avatar', 'Actions/Account/UploadAvatarAction').skipCsrf().rateLimit(20, 'minute')
route.delete('/api/me/avatar', 'Actions/Account/DeleteAvatarAction').skipCsrf().rateLimit(20, 'minute')
route.get('/api/avatars/{userId}', 'Actions/Account/ShowAvatarAction')

// The Rex theme picker on the account page posts here (hqorgs/bughq#77). A
// plain form, so it answers with a 303 back to /account#appearance. The theme
// is a cookie, not account data, so it needs no session.
route.post('/api/theme', 'Actions/Account/SaveThemeAction').skipCsrf().rateLimit(30, 'minute')

route.post('/payments/checkout', 'Actions/Payment/CreateCheckoutAction').middleware('auth').skipCsrf()
route.post('/webhooks/stripe', 'Actions/StripeWebhook').skipCsrf()
