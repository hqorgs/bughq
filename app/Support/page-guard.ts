import { sessionUser } from './access'

/**
 * Who a page request belongs to, for the redirects that keep guests and
 * signed-in people on their own side of the app.
 *
 * Read in a page's `<script server>` block, which then answers with a real
 * 302 (`setResponseStatus` / `setResponseHeader`) before anything paints. A
 * redirect the browser does itself after loading the page shows the wrong
 * page first; this one never sends it.
 */
interface PageRequest { cookie?: (name: string) => string | undefined | null, url?: () => string }

/** The signed-in user behind this request's `auth-token` cookie, or null. Never throws. */
export async function pageViewer(ctx: PageRequest | undefined): Promise<any | null> {
  const token = (ctx?.cookie && ctx.cookie('auth-token')) || ''
  if (!token)
    return null
  try {
    return (await sessionUser(token)) ?? null
  }
  catch {
    return null
  }
}

/** This request's path and query, for `?next=`. '' when there is no URL to read. */
export function pagePath(ctx: PageRequest | undefined): string {
  try {
    const raw = ctx?.url ? ctx.url() : ''
    if (!raw)
      return ''
    const u = new URL(raw)
    return u.pathname + u.search
  }
  catch {
    return ''
  }
}
