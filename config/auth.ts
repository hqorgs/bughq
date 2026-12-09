import type { AuthConfig } from '@stacksjs/types'
import process from 'node:process'
import { env } from '@stacksjs/env'

/**
 * **Authentication Configuration**
 *
 * This configuration defines all of your authentication options. Because Stacks is fully-typed,
 * you may hover any of the options below and the definitions will be provided. In case
 * you have any questions, feel free to reach out via Discord or GitHub Discussions.
 */
export default {
  enabled: true,

  /**
   * The authentication guard to use for your application.
   */
  default: 'api',

  /**
   * The authentication guards available for your application.
   */
  guards: {
    api: {
      driver: 'token',
      provider: 'users',
    },
  },

  /**
   * The authentication providers available for your application.
   */
  providers: {
    users: {
      driver: 'database',
      table: 'users',
    },
  },

  /**
   * The username field used for authentication.
   */
  username: env.AUTH_USERNAME_FIELD || 'email',

  /**
   * The password field used for authentication.
   */
  password: env.AUTH_PASSWORD_FIELD || 'password',

  /**
   * Access-token expiry in milliseconds (default: 7 days).
   *
   * The lifetime of a token issued WITHOUT a browser-session policy: a personal
   * access token, and social sign-in while it is still the app's own action.
   * Browser sign-in (login, register, the two-factor step) reads the
   * `browserSession` block below instead, whose baseline is the same week.
   * AUTH_TOKEN_EXPIRY overrides it per environment.
   */
  tokenExpiry: env.AUTH_TOKEN_EXPIRY || 7 * 24 * 60 * 60 * 1000,

  /**
   * Browser session policy, in milliseconds.
   *
   * The framework's LoginAction, RegisterAction and VerifyTwoFactorLoginAction
   * issue the session from these two lifetimes: `rememberedLifetime` when the
   * sign-in form's "Keep me signed in for 30 days" box is checked and
   * `baselineLifetime` otherwise. That one number stamps BOTH the
   * `oauth_access_tokens.expires_at` row and the cookie's Max-Age, and nothing
   * extends either afterwards, so it is the real session cap.
   *
   * `rememberedLifetime` is written out because it DEFAULTS TO
   * `baselineLifetime` when omitted: leaving it out would quietly turn 30 days
   * into 7 with no error anywhere. tests/unit/browser-session.test.ts holds it.
   */
  browserSession: {
    baselineLifetime: 7 * 24 * 60 * 60 * 1000,
    rememberedLifetime: 30 * 24 * 60 * 60 * 1000,

    // No refresh token. No /auth/refresh route is mounted and no cookie stores
    // one: the `auth-token` cookie IS the session, as it always was here.
    withRefreshToken: false,

    // A plain HTML navigation that posts to /logout lands on the sign-in page
    // instead of rendering the JSON answer. The dashboard and account pages
    // sign out with a fetch and are answered in JSON either way.
    logoutRedirect: '/login',
  },

  /**
   * The session cookie's attributes.
   *
   * What the app's own cookie helper wrote before the framework took sign-in
   * over, so a browser sees the same cookie: `auth-token`, whole site,
   * HttpOnly (always), SameSite=Lax.
   *
   * `secure` is decided here and not left to the framework's inference from
   * `config.app.url`, which falls back to a loopback host when APP_URL is
   * absent or could not be decrypted, and would then drop Secure from a 7 to
   * 30 day session cookie with nothing to notice it. Read from process.env, not
   * the typed `env`, for the same reason: an undecryptable value there is
   * undefined. The predicate is the one the app always used: Secure everywhere
   * except a local or test environment.
   */
  cookie: {
    name: 'auth-token',
    path: '/',
    sameSite: 'Lax',
    secure: !['', 'local', 'development', 'dev', 'test', 'testing']
      .includes(String(process.env.APP_ENV ?? process.env.NODE_ENV ?? '').toLowerCase()),
  },

  /**
   * Refresh-token expiry in milliseconds. NOT WIRED UP: there is no refresh
   * exchange in this app (no /auth/refresh route, no client refresh loop), and
   * `browserSession.withRefreshToken` is off, so a browser sign-in mints none.
   * Kept only because the framework AuthConfig type carries the field.
   */
  refreshTokenExpiry: env.AUTH_REFRESH_TOKEN_EXPIRY || 7 * 24 * 60 * 60 * 1000,

  /**
   * The token rotation time in hours (default: 24 hours).
   */
  tokenRotation: env.AUTH_TOKEN_ROTATION || 24,

  /**
   * The token abilities that are granted by default.
   */
  defaultAbilities: ['*'],

  /**
   * The token name used when creating new tokens.
   *
   * The cookie is named by `cookie.name` above. This is the label a token row
   * carries; the framework falls back to it for the cookie only when
   * `cookie.name` is unset, and the two are the same string here.
   */
  defaultTokenName: 'auth-token',

  /**
   * Password reset configuration.
   */
  passwordReset: {
    /**
     * Where the emailed reset link points. `{token}` and `{email}` are
     * filled in by the framework's password-reset sender.
     *
     * TEMPORARY: absolute local URL for the local-dev phase; switch to the
     * path template '/reset-password?token={token}&email={email}' at launch
     * so it resolves against the deployed app URL.
     */
    url: env.AUTH_PASSWORD_RESET_URL || `${/^https?:\/\//.test(String(env.APP_URL || '')) ? String(env.APP_URL).replace(/\/$/, '') : 'http://localhost:3100'}/reset-password?token={token}&email={email}`,

    /**
     * Token expiration time in minutes.
     * After this time, the reset link becomes invalid.
     *
     * @default 60
     */
    expire: env.AUTH_PASSWORD_RESET_EXPIRE ||60,

    /**
     * Throttle time in seconds between password reset requests.
     * Users must wait this long before requesting another reset email.
     *
     * @default 60
     */
    throttle: env.AUTH_PASSWORD_RESET_THROTTLE ||60,
  },
} satisfies AuthConfig
