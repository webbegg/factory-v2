// The board's write token. Opening the URL `factory` printed sets the session
// cookie and redirects to `#token=<t>`; the tab keeps that token in
// localStorage, which is per origin (port included), and sends it on every API
// write. The cookie alone can't write: cookies ignore ports, so a job's dev
// server on another localhost port receives it when you open it in this browser.

// Relative, not `~~`: bun test loads this file too, and only Nuxt resolves the alias.
import { SESSION_HEADER } from '../../server/factory/types'

const KEY = 'factory.session'
const PREFIX = '#token='

type Store = Pick<Storage, 'getItem' | 'setItem'>

/**
 * Keeps the token from `href`'s `#token=` fragment, if it has one, and returns
 * `href` without the fragment (null: nothing to rewrite). An empty token is
 * dropped but never replaces the kept one.
 */
export function takeSessionToken(href: string, storage: Store): string | null {
  const url = new URL(href)
  if (!url.hash.startsWith(PREFIX)) return null
  const token = decodeURIComponent(url.hash.slice(PREFIX.length))
  if (token) storage.setItem(KEY, token)
  url.hash = ''
  return url.toString()
}

/** The header that proves an API write comes from a tab `factory` opened. */
export function sessionHeaders(storage: Store): Record<string, string> {
  const token = storage.getItem(KEY)
  return token ? { [SESSION_HEADER]: token } : {}
}
