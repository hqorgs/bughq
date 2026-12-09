/**
 * Signing in, through the router, against a real database.
 *
 * Sign-in is the framework's: LoginAction, RegisterAction,
 * VerifyTwoFactorLoginAction and LogoutAction resolve from @stacksjs/defaults,
 * and config/auth.ts decides what they issue. Nothing in app/ would notice if a
 * route stopped resolving, a config block went missing or the pages stopped
 * reading the cookie the actions write, so this starts the app the way
 * `bun run dev` does and asks it over HTTP.
 *
 * It needs two things, and skips every test without both.
 *
 * PostgreSQL, because the migrations are written for it. Name a local server a
 * database may be created on and the run makes one, migrates it and drops it
 * afterwards:
 *
 *   STACKS_TEST_POSTGRES_URL=postgres://postgres@127.0.0.1:5432/postgres \
 *     bun test ./tests/feature/sign-in.test.ts
 *
 * And a checkout with no `.env` in it. resources/plugins/preloader.ts loads
 * that file with `overload: true`, and `buddy migrate` reads it too, so while
 * it exists it beats every variable set below, the database included: the
 * servers would register these test accounts in whatever database the file
 * names. With no file, the environment written here is all there is. Before
 * the first write the run still checks that the migrations and the servers
 * really are on the database it created.
 *
 * CI has no `.env` and, today, no PostgreSQL service, so it skips these.
 *
 * SIGN_IN_TEST_LOG=<path> writes what the servers printed to that file when
 * the run ends, for when a server dies and the failures only say ECONNREFUSED.
 */
import type { CreatedDisposableDatabase } from '@stacksjs/testing'
import type { Subprocess } from 'bun'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import process from 'node:process'
import { createDisposableDatabase, disposablePostgresUrl } from '@stacksjs/testing'
import { SQL } from 'bun'

/** What the route's `honeypot:strict` middleware answers a link in a name with. */
const LINK_IN_NAME_MESSAGE = 'A name can\u2019t contain a link. Please enter just your name.'

const ROOT = new URL('../..', import.meta.url).pathname
const WEEK = 7 * 24 * 60 * 60
const MONTH = 30 * 24 * 60 * 60
const PASSWORD = `pw-${randomBytes(9).toString('hex')}`
const EMAIL = `sign-in-${randomBytes(4).toString('hex')}@example.test`

let database: CreatedDisposableDatabase | undefined
let sql: SQL | undefined
let api: Subprocess<'ignore', 'pipe', 'pipe'> | undefined
let views: Subprocess<'ignore', 'pipe', 'pipe'> | undefined
let site = ''
let apiLog = ''

/** A port nothing is listening on. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function listening(port: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      const socket = await Bun.connect({ hostname: '127.0.0.1', port, socket: { data() {}, open() {}, error() {} } })
      socket.end()
      return true
    }
    catch {
      await Bun.sleep(250)
    }
  }
  return false
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder()
  for await (const chunk of stream)
    apiLog += decoder.decode(chunk, { stream: true })
}

/** Stop a server and whatever it started, then make sure it is gone. */
async function stop(proc: Subprocess | undefined): Promise<void> {
  if (!proc || proc.exitCode !== null)
    return
  proc.kill('SIGTERM')
  const gone = await Promise.race([proc.exited.then(() => true), Bun.sleep(3000).then(() => false)])
  if (!gone)
    proc.kill('SIGKILL')
}

interface Answer {
  status: number
  /** The raw Set-Cookie value, or '' when the answer set none. */
  setCookie: string
  /** `auth-token=<value>`, ready to send back as a Cookie header. */
  cookie: string
  location: string
  body: Record<string, unknown>
  text: string
}

async function ask(method: string, path: string, options: { json?: unknown, cookie?: string, accept?: string } = {}): Promise<Answer> {
  const headers: Record<string, string> = { origin: site }
  if (options.json !== undefined)
    headers['content-type'] = 'application/json'
  if (options.cookie)
    headers.cookie = options.cookie
  if (options.accept)
    headers.accept = options.accept
  const response = await fetch(`${site}${path}`, {
    method,
    headers,
    body: options.json === undefined ? undefined : JSON.stringify(options.json),
    redirect: 'manual',
  })
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text) as Record<string, unknown>
  }
  catch {}
  const setCookie = response.headers.get('set-cookie') ?? ''
  return { status: response.status, setCookie, cookie: setCookie.split(';')[0] ?? '', location: response.headers.get('location') ?? '', body, text }
}

/** A Set-Cookie value as its name=value and its attributes. */
function attributes(setCookie: string): string[] {
  return setCookie.split(';').map(part => part.trim())
}

/**
 * A lifetime in seconds is the tier it was issued for. The framework reports
 * what is left of the token when it answers, so a second that ticks over
 * between issuing and answering shows up as one less: 604799 for a week.
 */
function expectLifetime(seconds: unknown, tier: number): void {
  expect(Number(seconds)).toBeLessThanOrEqual(tier)
  expect(Number(seconds)).toBeGreaterThanOrEqual(tier - 2)
}

/** The session cookie every sign-in must issue, for a lifetime in seconds. */
function expectSessionCookie(setCookie: string, lifetime: number): void {
  const parts = attributes(setCookie)
  // Never print the token: compare the shape, not the value.
  expect(/^auth-token=[0-9a-f]{80}$/.test(parts[0] ?? '')).toBe(true)
  expect(parts).toContain('Path=/')
  expect(parts).toContain('HttpOnly')
  expect(parts).toContain('SameSite=Lax')
  expectLifetime(parts.find(part => part.startsWith('Max-Age='))?.slice('Max-Age='.length), lifetime)
  expect(parts.some(part => part.startsWith('Domain='))).toBe(false)
}

/** How long the newest session row for this address lasts, in seconds. */
async function newestTokenLifetime(email: string): Promise<number> {
  const rows = await sql!.unsafe(
    `SELECT round(extract(epoch from (t.expires_at - t.created_at))) AS life
       FROM oauth_access_tokens t JOIN users u ON u.id = t.user_id
      WHERE u.email = $1 AND t.tokenable_type = 'users' ORDER BY t.id DESC LIMIT 1`,
    [email],
  ) as { life: string | number }[]
  return Number(rows[0]?.life)
}

function totp(secret: string, at: number = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of secret.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  const offset = mac[mac.length - 1]! & 15
  return String((mac.readUInt32BE(offset) & 0x7FFFFFFF) % 1_000_000).padStart(6, '0')
}

const withDatabase = !!disposablePostgresUrl()
// See the note at the top: a `.env` here would decide the database, not this file.
const ownsItsEnvironment = !existsSync(join(ROOT, '.env'))

describe.skipIf(!withDatabase || !ownsItsEnvironment)('signing in, through the router', () => {
  beforeAll(async () => {
    database = await createDisposableDatabase('postgres', { prefix: 'bughq_test' })
    sql = new SQL(database.sqlOptions!)

    const [viewsPort, apiPort] = [await freePort(), await freePort()]
    site = `http://localhost:${viewsPort}`
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      TMPDIR: process.env.TMPDIR ?? '/tmp',
      ...database.env,
      DB_SSL: 'false',
      APP_NAME: 'bughq',
      APP_ENV: 'local',
      APP_KEY: `base64:${randomBytes(32).toString('base64')}`,
      APP_URL: site,
      PORT: String(viewsPort),
      PORT_API: String(apiPort),
      MAIL_MAILER: 'log',
      QUEUE_DRIVER: 'sync',
      STRIPE_SECRET_KEY: '',
      STRIPE_PUBLISHABLE_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      GITHUB_CLIENT_ID: '',
      GOOGLE_CLIENT_ID: '',
      STACKS_DEV_SERVER: '1',
    }

    const run = (script: string, ...args: string[]) => Bun.spawn(['bun', script, ...args], { cwd: ROOT, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })

    const migrate = run('node_modules/@stacksjs/buddy/dist/cli.js', 'migrate')
    const migrated = await new Response(migrate.stdout).text()
    expect(await migrate.exited, migrated.slice(-600)).toBe(0)
    const tables = await sql.unsafe(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('users', 'oauth_access_tokens', 'hq_connect_codes')`) as { n: number }[]
    expect(tables[0]?.n, 'the migrations did not run against the database this run created').toBe(3)

    api = run('node_modules/@stacksjs/actions/dist/dev/api.js')
    views = run('node_modules/@stacksjs/actions/dist/dev/views.js')
    void collect(api.stdout)
    void collect(api.stderr)
    void collect(views.stdout)
    void collect(views.stderr)

    expect(await listening(apiPort, 60_000), apiLog.slice(-600)).toBe(true)
    expect(await listening(viewsPort, 60_000), apiLog.slice(-600)).toBe(true)

    // Before anything is written: a read that makes the API open its database
    // connection, then proof that the connection is to the database made
    // above. A server that had read some other database's name from anywhere
    // fails here, having only looked up a token that does not exist.
    await ask('GET', '/api/me', { cookie: `auth-token=${'0'.repeat(80)}` })
    const connected = await sql.unsafe('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()') as { n: number }[]
    expect(connected[0]?.n ?? 0, 'the servers are not connected to the database this run created').toBeGreaterThan(0)
  }, 150_000)

  afterAll(async () => {
    if (process.env.SIGN_IN_TEST_LOG)
      await Bun.write(process.env.SIGN_IN_TEST_LOG, apiLog)
    try {
      await stop(views)
      await stop(api)
      await sql?.close()
    }
    finally {
      await database?.drop()
    }
  }, 30_000)

  let session = ''

  test('registering signs in for a week, with the session cookie', async () => {
    const answer = await ask('POST', '/register', { json: { name: 'Ada Lovelace', email: EMAIL, password: PASSWORD, _hp: '', _renderedMs: 6000 } })

    expect(answer.status).toBe(200)
    expectSessionCookie(answer.setCookie, WEEK)
    expect(/^[0-9a-f]{80}$/.test(String(answer.body.token))).toBe(true)
    expectLifetime(answer.body.expires_in, WEEK)
    expect(answer.body.user).toMatchObject({ email: EMAIL, name: 'Ada Lovelace' })
    // The cookie is the session: nothing exchanges a refresh token here.
    expect('refresh_token' in answer.body).toBe(false)
    expectLifetime(await newestTokenLifetime(EMAIL), WEEK)
    session = answer.cookie
  })

  test('registering still does what it did beside creating the user', async () => {
    const users = await sql!.unsafe('SELECT name, email FROM users WHERE email = $1', [EMAIL]) as { name: string, email: string }[]
    expect(users).toEqual([{ name: 'Ada Lovelace', email: EMAIL }])

    // user:registered still fires, and reaches the listener app/Events.ts maps
    // it to. That listener, app/Actions/SendWelcomeEmail.ts, is the unedited
    // scaffold: it reads the payload with `request.get`, which an event
    // payload does not have, so it has never sent a mail. That was as true
    // under the app's own RegisterAction (same dispatch, same payload), so the
    // test pins that the event reaches it, not that a mail goes out.
    const deadline = Date.now() + 4000
    const reached = () => apiLog.includes('"SendWelcomeEmail" for event "user:registered"') || apiLog.includes(`Welcome email sent to ${EMAIL}`)
    while (!reached() && Date.now() < deadline)
      await Bun.sleep(100)
    expect(reached()).toBe(true)
  })

  test('a link in the name is refused before anything is written', async () => {
    const email = `spam-${EMAIL}`
    const answer = await ask('POST', '/register', { json: { name: 'Bonus https://bit.ly/x', email, password: PASSWORD, _hp: '', _renderedMs: 6000 } })

    expect(answer.status).toBe(422)
    expect(answer.body.message).toBe(LINK_IN_NAME_MESSAGE)
    expect(answer.setCookie).toBe('')
    expect(await sql!.unsafe('SELECT id FROM users WHERE email = $1', [email])).toHaveLength(0)
    expect(apiLog).not.toContain(`would send → ${email}`)
  })

  test('the cookie is who a request and a server-rendered page see', async () => {
    const me = await ask('GET', '/api/me', { cookie: session })
    expect(me.status, me.text.slice(0, 200)).toBe(200)
    expect(me.body.user).toMatchObject({ email: EMAIL })

    // A server-rendered page resolves the same cookie through
    // app/Support/access.ts. Compared as booleans so a failure does not print
    // the page.
    const page = await ask('GET', '/projects', { cookie: session })
    expect(page.status).toBe(200)
    expect(page.text.includes('No apps yet') || page.text.includes('New app')).toBe(true)
    expect((await ask('GET', '/projects')).text.includes('No apps yet')).toBe(false)
  })

  test('signing out clears the cookie and ends the session', async () => {
    const answer = await ask('POST', '/logout', { cookie: session })

    expect(answer.status).toBe(200)
    expect(answer.body.message).toBe('Successfully logged out')
    const parts = attributes(answer.setCookie)
    expect(parts[0]).toBe('auth-token=')
    expect(parts).toContain('Max-Age=0')
    expect(parts).toContain('Path=/')
    expect(parts).toContain('HttpOnly')
    expect(parts).toContain('SameSite=Lax')
    // Clearing alone would leave a copied cookie working.
    expect((await ask('GET', '/api/me', { cookie: session })).status).toBe(401)
  })

  test('an HTML navigation that signs out lands on the sign-in page', async () => {
    const signedIn = await ask('POST', '/login', { json: { email: EMAIL, password: PASSWORD } })
    expect(signedIn.status).toBe(200)
    const answer = await ask('POST', '/logout', { cookie: signedIn.cookie, accept: 'text/html,application/xhtml+xml' })
    expect(answer.status).toBe(303)
    expect(answer.location).toBe('/login')
    expect(attributes(answer.setCookie)).toContain('Max-Age=0')
    // Signing out is for somebody signed in: the route is behind `auth`.
    expect((await ask('POST', '/logout')).status).toBe(401)
  })

  test('a wrong password signs nobody in', async () => {
    const answer = await ask('POST', '/login', { json: { email: EMAIL, password: `${PASSWORD}-wrong` } })
    expect(answer.status).toBe(401)
    expect(answer.body.message).toBe('Incorrect email or password')
    expect(answer.setCookie).toBe('')
  })

  test('signing in lasts a week', async () => {
    // However the address was typed: it is stored lowercase.
    const answer = await ask('POST', '/login', { json: { email: EMAIL.toUpperCase(), password: PASSWORD } })

    expect(answer.status).toBe(200)
    expectSessionCookie(answer.setCookie, WEEK)
    expectLifetime(answer.body.expires_in, WEEK)
    expect(answer.body.access_token).toBe(answer.body.token)
    expect('refresh_token' in answer.body).toBe(false)
    expectLifetime(await newestTokenLifetime(EMAIL), WEEK)
    session = answer.cookie
  })

  test('and 30 days with "keep me signed in"', async () => {
    const answer = await ask('POST', '/login', { json: { email: EMAIL, password: PASSWORD, remember: true } })

    expect(answer.status).toBe(200)
    expectSessionCookie(answer.setCookie, MONTH)
    expectLifetime(answer.body.expires_in, MONTH)
    expectLifetime(await newestTokenLifetime(EMAIL), MONTH)
    const refresh = await sql!.unsafe('SELECT count(*)::int AS n FROM oauth_refresh_tokens') as { n: number }[]
    expect(refresh[0]?.n).toBe(0)
  })

  test('the connect approve page sends a signed-out person to sign in and back', async () => {
    const started = await ask('POST', '/api/cli/connect', { json: { app: 'sign-in-test' } })
    expect(started.status).toBe(201)
    const code = String(started.body.code)
    const approve = `/cli/connect?code=${code}`
    const next = encodeURIComponent(approve)

    // Signed out: the page offers sign-in and sign-up, each with the way back.
    const signedOut = await ask('GET', approve)
    expect(signedOut.text.includes('Sign in to connect your app')).toBe(true)
    expect(signedOut.text.includes(`href="/login?next=${next}"`)).toBe(true)
    expect(signedOut.text.includes(`href="/register?next=${next}"`)).toBe(true)

    // The two pages hand it to each other, and hand on nothing else.
    expect((await ask('GET', `/login?next=${next}`)).text.includes(`href="/register?next=${next}"`)).toBe(true)
    expect((await ask('GET', `/register?next=${next}`)).text.includes(`href="/login?next=${next}"`)).toBe(true)
    const elsewhere = encodeURIComponent(`https://evil.example${approve}`)
    const plain = (await ask('GET', `/login?next=${elsewhere}`)).text
    expect(plain.includes('href="/register"')).toBe(true)
    expect(plain.includes('evil.example')).toBe(false)
    expect((await ask('GET', '/register?next=%2Fdashboard')).text.includes('href="/login"')).toBe(true)

    // Signed in, with the cookie the framework's LoginAction issued: the page
    // asks for the confirmation code, and the approval goes through.
    const signedIn = await ask('GET', approve, { cookie: session })
    expect(signedIn.text.includes('Connect sign-in-test to bughq?')).toBe(true)
    expect(signedIn.text.includes('Sign in to connect your app')).toBe(false)

    const refused = await ask('POST', `/api/cli/connect/${code}/approve`, { json: { confirm: started.body.confirmCode } })
    expect(refused.status).toBe(401)
    const approved = await ask('POST', `/api/cli/connect/${code}/approve`, { json: { confirm: started.body.confirmCode }, cookie: session })
    expect(approved.status).toBe(200)
    expect(approved.body.ok).toBe(true)
  })

  test('a two-factor account gets no session until the code, then the tier it asked for', async () => {
    const generated = await ask('POST', '/generate-two-factor-secret', { json: {}, cookie: session })
    expect(generated.status).toBe(200)
    const secret = String(generated.body.secret)
    const enabledAt = Date.now()
    expect((await ask('POST', '/enable-two-factor', { json: { code: totp(secret, enabledAt) }, cookie: session })).status).toBe(200)

    const first = await ask('POST', '/login', { json: { email: EMAIL, password: PASSWORD, remember: true } })
    expect(first.status).toBe(200)
    expect(first.body.requires_two_factor).toBe(true)
    expect(first.setCookie).toBe('')
    expect('token' in first.body).toBe(false)

    // A code is good once, and enabling just used this window's: the next
    // window's is the first one sign-in will take, and the server accepts a
    // code one step ahead of its clock.
    const code = totp(secret, enabledAt + 30_000)
    // `remember` is not sent again: the challenge carries the choice.
    const second = await ask('POST', '/verify-two-factor-login', { json: { challenge_token: first.body.challenge_token, code } })
    expect(second.status).toBe(200)
    expectSessionCookie(second.setCookie, MONTH)
    expectLifetime(second.body.expires_in, MONTH)

    // The challenge is spent, whatever is sent with it.
    const again = await ask('POST', '/verify-two-factor-login', { json: { challenge_token: first.body.challenge_token, code: totp(secret, enabledAt + 60_000) } })
    expect(again.status).toBe(401)
    expect(again.setCookie).toBe('')
  })
})
