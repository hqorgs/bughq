import { safeReturnPath } from '@stacksjs/hq/connect-return'

/**
 * Where sign-in may send someone back to, and nowhere else.
 *
 * `?next=` arrives from the address bar, so it is only ever followed when it
 * is a same-origin path to one of this app's signed-in pages, or the CLI
 * connect page. Anything else (another origin, `//host`, a marketing page,
 * junk) reads as no destination, and the caller falls back to the dashboard.
 *
 * Plain functions over strings, so the server blocks (to 302) and the client
 * blocks (to navigate after a successful sign-in) share one definition.
 */
const CONNECT_PAGE = /^\/cli\/connect\?code=[\w-]{16,128}$/
const APP_PAGES = /^\/(?:dashboard|account|settings|projects(?:\/new)?|issue\/[\w-]+)(?:\?[^\s#]*)?$/

export function authReturnPath(next: unknown): string {
  return safeReturnPath(next, [CONNECT_PAGE, APP_PAGES])
}

/** The sign-in URL for a guest who asked for `path`, carrying it as `next` when it is one of ours. */
export function signInPath(path: unknown): string {
  const back = authReturnPath(path)
  return back ? `/login?next=${encodeURIComponent(back)}` : '/login'
}
