// The board's write token. Opening the URL `factory` printed sets the session
// cookie and redirects to `#token=<t>`; the tab keeps that token in
// localStorage, which is per origin (port included), and sends it on every API
// write. The cookie alone can't write: cookies ignore ports, so a job's dev
// server on another localhost port receives it when you open it in this browser.

// Relative, not `~~`: bun test loads this file too, and only Nuxt resolves the alias.
import { SESSION_HEADER } from '../../server/factory/types'

export { SESSION_HEADER }

const KEY = 'factory.session'
const PREFIX = '#token='

type Store = Pick<Storage, 'getItem' | 'setItem'>

/**
 * Keeps the token from `href`'s `#token=` fragment, if it has one and
 * `accepted` (the server) says it is this board's, and returns `href` without
 * the fragment (null: nothing to rewrite). Any page can link here with a
 * fragment of its choosing, so an empty, malformed or refused token is dropped
 * and never replaces the kept one.
 */
export async function takeSessionToken(href: string, storage: Store, accepted: (token: string) => Promise<boolean>): Promise<string | null> {
  const url = new URL(href)
  if (!url.hash.startsWith(PREFIX)) return null
  let token = ''
  try {
    token = decodeURIComponent(url.hash.slice(PREFIX.length))
  } catch {
    // a malformed fragment such as `#token=%`
  }
  if (token && await accepted(token).catch(() => false)) storage.setItem(KEY, token)
  url.hash = ''
  return url.toString()
}

/** The header that proves an API write comes from a tab `factory` opened. */
export function sessionHeaders(storage: Store): Record<string, string> {
  const token = storage.getItem(KEY)
  return token ? { [SESSION_HEADER]: token } : {}
}
