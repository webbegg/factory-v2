import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exec } from './exec'
import { runChecksScript } from './gate'
import { requestRefusal } from './service'
import { sessionHeaders, takeSessionToken } from '../../app/utils/session'
import { SESSION_HEADER, SESSION_REQUIRED, cookieToken, sessionCookieName, sessionToken, tokenLanding, tokenMatches } from './session'
import { realSandbox } from './testing'

describe('session token (#85)', () => {
  test('one per process, 43 base64url chars, shared through globalThis', () => {
    const t = sessionToken()
    expect(t).toMatch(/^[\w-]{43}$/)
    expect(sessionToken()).toBe(t)
    expect((globalThis as Record<symbol, { token?: string }>)[Symbol.for('factory.session')]?.token).toBe(t)
  })

  test('the cookie gets its own token, so a page that receives the cookie never learns the URL token', () => {
    const c = cookieToken()
    expect(c).toMatch(/^[\w-]{43}$/)
    expect(cookieToken()).toBe(c)
    expect(c).not.toBe(sessionToken())
  })

  test('tokenMatches: equal only; different, different-length and missing values are false', () => {
    expect(tokenMatches('abc', 'abc')).toBe(true)
    expect(tokenMatches('abd', 'abc')).toBe(false)
    expect(tokenMatches('abcd', 'abc')).toBe(false)
    expect(tokenMatches('', 'abc')).toBe(false)
    expect(tokenMatches(undefined, 'abc')).toBe(false)
  })

  test('sessionCookieName carries the Host port', () => {
    expect(sessionCookieName('localhost:5139')).toBe('factory_session_5139')
    expect(sessionCookieName('localhost:4400')).not.toBe(sessionCookieName('localhost:5139'))
    expect(sessionCookieName('[::1]:4400')).toBe('factory_session_4400')
    expect(sessionCookieName('localhost')).toBe('factory_session_80')
    expect(sessionCookieName(undefined)).toBe('factory_session_80')
  })

  test('never in process.env, nor in what checks.sh receives', async () => {
    const t = sessionToken()
    for (const v of Object.values(process.env)) {
      expect(v ?? '').not.toContain(t)
      expect(v ?? '').not.toContain(cookieToken())
    }
    const dir = await mkdtemp(join(tmpdir(), 'session-env-'))
    try {
      const res = await runChecksScript('env', dir, 1)
      expect(res.code).toBe(0)
      expect(res.output).toContain('CI=1')
      expect(res.output).not.toContain(t)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('tokenLanding (#85)', () => {
  const token = 'x'.repeat(43)
  const cookie = 'c'.repeat(43)
  const host = 'localhost:5139'

  test('a matching token sets the cookie and redirects without it in the query, handing it to the tab in the fragment', () => {
    const res = tokenLanding({ method: 'GET', path: `/?job=001-a&token=${token}&x=1`, host }, token, cookie)
    expect(res).toEqual({ location: `/?job=001-a&x=1#token=${token}`, cookie: `factory_session_5139=${cookie}; HttpOnly; SameSite=Strict; Path=/` })
    expect(tokenLanding({ method: 'GET', path: `/?token=${token}`, host }, token, cookie)?.location).toBe(`/#token=${token}`)
  })

  test('a wrong token redirects with no cookie and no token', () => {
    const res = tokenLanding({ method: 'GET', path: '/inbox?token=wrong', host }, token, cookie)
    expect(res).toEqual({ location: '/inbox', cookie: null })
    expect(res?.location).not.toContain('wrong')
    expect(res?.location).not.toContain(token)
    expect(SESSION_REQUIRED).not.toContain(token)
  })

  test('requests without a token, API paths and other methods pass through', () => {
    expect(tokenLanding({ method: 'GET', path: '/?job=001-a', host }, token, cookie)).toBeNull()
    expect(tokenLanding({ method: 'GET', path: `/api/state?token=${token}`, host }, token, cookie)).toBeNull()
    expect(tokenLanding({ method: 'POST', path: `/?token=${token}`, host }, token, cookie)).toBeNull()
  })

  test('the redirect stays on this site', () => {
    expect(tokenLanding({ method: 'GET', path: '/.//evil.com/?token=x', host }, token, cookie)?.location).toBe('/evil.com/')
  })

  test('the cookie value never opens a session', () => {
    expect(tokenLanding({ method: 'GET', path: `/?token=${cookie}`, host }, token, cookie)).toEqual({ location: '/', cookie: null })
  })
})

describe('the tab\'s session token', () => {
  const store = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  }
  const valid = (t: string) => Promise.resolve(t === 'abc')

  test('taken from the landing fragment once the server accepts it, which is then dropped; the query stays', async () => {
    const s = store()
    expect(await takeSessionToken('http://localhost:4400/?job=001-a#token=abc', s, valid)).toBe('http://localhost:4400/?job=001-a')
    expect(sessionHeaders(s)).toEqual({ [SESSION_HEADER]: 'abc' })
  })

  test('no fragment, or another one, leaves the kept token alone', async () => {
    const s = store()
    expect(await takeSessionToken('http://localhost:4400/#token=abc', s, valid)).toBe('http://localhost:4400/')
    expect(await takeSessionToken('http://localhost:4400/?job=1', s, valid)).toBeNull()
    expect(await takeSessionToken('http://localhost:4400/#section', s, valid)).toBeNull()
    expect(await takeSessionToken('http://localhost:4400/#token=', s, valid)).toBe('http://localhost:4400/')
    expect(sessionHeaders(s)).toEqual({ [SESSION_HEADER]: 'abc' })
  })

  // any page, a job's dev server included, can link to the board with a fragment of its choosing
  test('a planted or malformed token is dropped and never replaces the kept one', async () => {
    const s = store()
    await takeSessionToken('http://localhost:4400/#token=abc', s, valid)
    expect(await takeSessionToken('http://localhost:4400/#token=planted', s, valid)).toBe('http://localhost:4400/')
    expect(await takeSessionToken('http://localhost:4400/#token=%', s, valid)).toBe('http://localhost:4400/')
    expect(await takeSessionToken('http://localhost:4400/#token=x', s, () => Promise.reject(new Error('offline')))).toBe('http://localhost:4400/')
    expect(sessionHeaders(s)).toEqual({ [SESSION_HEADER]: 'abc' })
  })

  test('no kept token, no header', () => {
    expect(sessionHeaders(store())).toEqual({})
  })
})

describe.skipIf(!realSandbox)('the API refuses sandboxed checks.sh over localhost, for real (#85)', () => {
  let root = ''
  afterAll(() => rm(root, { recursive: true, force: true }))

  test('a curl from checks.sh gets a 403; the board\'s cookie and session header get through', async () => {
    const token = sessionToken()
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(req) {
        const url = new URL(req.url)
        const host = req.headers.get('host') ?? undefined
        const cookie = req.headers.get('cookie')?.split(/;\s*/).find(c => c.startsWith(`${sessionCookieName(host)}=`))
        const refused = requestRefusal({
          host,
          origin: req.headers.get('origin') ?? undefined,
          fetchSite: req.headers.get('sec-fetch-site') ?? undefined,
          method: req.method,
          path: url.pathname,
          contentType: req.headers.get('content-type') ?? undefined,
          session: cookie?.slice(cookie.indexOf('=') + 1),
          header: req.headers.get(SESSION_HEADER) ?? undefined
        }, { token, cookie: cookieToken() })
        return refused ? new Response(refused.message, { status: refused.status }) : Response.json({ ok: true })
      }
    })
    try {
      root = await mkdtemp(join(tmpdir(), 'session-sbx-'))
      const repo = join(root, 'repo')
      await exec('git', ['init', '-q', '-b', 'main', repo], { cwd: root })
      await exec('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo })
      await exec('git', ['worktree', 'add', '-q', '.worktrees/001-x', '-b', 'factory/001-x'], { cwd: repo })
      const wt = join(repo, '.worktrees', '001-x')
      const url = `http://127.0.0.1:${server.port}/api/settings/config`
      const script = `echo "CODE[$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' ${url})]"`
      const res = await runChecksScript(script, wt, 2, undefined, { gitDir: join(repo, '.git'), domains: [] })
      expect(res.output).toContain('CODE[403]')

      // the control: the board's own cookie and header, from outside the sandbox; the cookie alone is refused
      const boardCookie = `${sessionCookieName(`127.0.0.1:${server.port}`)}=${cookieToken()}`
      const ok = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cookie': boardCookie, [SESSION_HEADER]: token },
        body: '{}'
      })
      expect(ok.status).not.toBe(403)
      const cookieOnly = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': boardCookie }, body: '{}' })
      expect(cookieOnly.status).toBe(403)
    } finally {
      void server.stop(true)
    }
  }, 60_000)
})
