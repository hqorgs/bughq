/**
 * Scene data for the homepage's cinema-bento layout.
 *
 * The view stays a template: every animated line, tab, step and pillar is
 * declared here as plain data, highlighted on the server, and timed on one
 * millisecond clock so the desktop window and the phone tell one story in
 * lockstep. The CSS reads three custom properties per line (`--delay`,
 * `--chars`, `--dur`) and does the rest; nothing here runs in the browser.
 *
 * Honesty notes, because this is marketing copy:
 * - Source maps and native symbols go up with `POST /api/debug-files`, an
 *   upload token and gzip, exactly as docs/capture/desktop.md shows.
 * - A frame names a `.stx` file because stx can emit client source maps
 *   (`STX_SOURCE_MAPS`) whose sources are paths relative to the project.
 * - Alerts fire on a new issue and on a regression, to Slack, Discord or
 *   email (docs/use/releases-alerts.md). Nothing here claims more channels.
 * - Resolving an issue in a release keeps it resolved for events from older
 *   releases and reopens it as a regression only for a newer one
 *   (`shouldReopenForRelease` in app/Errors/workflow.ts).
 * - `@bughq/sdk` and `@bughq/stacks` are on npm; `bughq/bughq-laravel` is on
 *   Packagist. In Bun the SDK does not hook the process, so the Bun tab hands
 *   errors over from `Bun.serve`'s own `error` handler.
 * - The phone shows the issue list in a mobile browser and a Slack message,
 *   not a native BugHQ app.
 */
import type { DiffSign, EventLine } from './highlight'
import { escapeHtml, highlightCli, highlightDiff, highlightEnv, highlightEvent, highlightPhp, highlightTs, visibleText } from './highlight'

/** Left-pane and right-pane character budgets, so nothing clips at 1440px or 390px. */
export const LEFT_BUDGET = 44
export const RIGHT_BUDGET = 28

/** One line of a panel, already highlighted, with its place on the clock. */
export interface TimedLine {
  html: string
  text: string
  kind: string
  delayMs: number
  chars: number
  durMs: number
  /** The three custom properties the CSS animates from, as an inline style value. */
  style: string
}

/** Typing speed: about 18ms a character, never faster than 260ms or slower than 900ms. */
export function typingDuration(chars: number): number {
  return Math.min(900, Math.max(260, chars * 18))
}

export function timed(html: string, delayMs: number, kind = 'line'): TimedLine {
  const text = visibleText(html)
  const chars = Math.max(1, text.length)
  const durMs = typingDuration(chars)
  return { html, text, kind, delayMs, chars, durMs, style: `--delay:${delayMs}ms;--chars:${chars};--dur:${durMs}ms` }
}

/** A value that appears at `inMs` and, unless it is the last one, leaves at `outMs`. */
export interface TimedState {
  label: string
  inMs: number
  outMs: number | null
  final: boolean
  style: string
}

/** The colour an issue status carries: resolved reads green, ignored grey, anything open red. */
export type StatusTone = 'ok' | 'muted' | 'error'

export function statusTone(label: string): StatusTone {
  if (label.startsWith('Resolved'))
    return 'ok'
  if (label === 'Ignored')
    return 'muted'
  return 'error'
}

/** States for an issue status, each carrying the tone its badge is drawn in. */
export function statusStates(list: Array<[string, number]>): Array<TimedState & { tone: StatusTone }> {
  return states(list).map(state => ({ ...state, tone: statusTone(state.label) }))
}

export function states(list: Array<[string, number]>): TimedState[] {
  return list.map(([label, inMs], index) => {
    const next = list[index + 1]
    const outMs = next ? next[1] : null
    return { label, inMs, outMs, final: !next, style: `--in:${inMs}ms;--out:${outMs ?? 0}ms` }
  })
}

// Hero: one release, from upload to a quiet issue list

/** The beats of the story, on one clock. */
export const BEATS = {
  upload: 0,
  deploy: 500,
  error: 1200,
  api: 1700,
  mapped: 2100,
  alert: 2600,
  fix: 3400,
  release: 4300,
  quiet: 5000,
} as const

const evt = (verb: string, target: string, result: string, time: string, tone: EventLine['tone']): EventLine => ({ verb, target, result, time, tone })

/** Desktop left pane: the event stream. */
const EVENTS: Array<[EventLine, number]> = [
  [evt('UPLOAD', 'assets/app.js.map', '201', '2.14.0', 'ok'), BEATS.upload],
  [evt('DEPLOY', 'checkout@2.14.0', 'live', 'prod', 'info'), BEATS.deploy],
  [evt('ERROR', 'TypeError, browser', 'new', 'Chrome', 'error'), BEATS.error],
  [evt('ERROR', 'POST /api/cart 500', 'new', 'Bun', 'error'), BEATS.api],
  [evt('MAP', 'frame to checkout.stx:42', 'ok', '', 'ok'), BEATS.mapped],
  [evt('GROUP', 'TypeError, 42 events', '1 issue', '', 'info'), 2350],
  [evt('ALERT', 'Slack #oncall', 'sent', '', 'warn'), BEATS.alert],
  [evt('RESOLVE', 'in next release', 'set', '', 'ok'), BEATS.fix],
  [evt('DEPLOY', 'checkout@2.14.1', 'live', 'prod', 'info'), BEATS.release],
  [evt('EVENT', 'late 2.14.0 tab', 'kept', '', 'ok'), BEATS.quiet],
]

export const heroEvents: TimedLine[] = EVENTS.map(([line, delay]) => {
  const row = timed(highlightEvent(line), delay, `evt evt--${line.tone}`)
  // The row is a grid, so its visible width is the parts plus one gap each.
  return { ...row, text: [line.verb, line.target, line.result, line.time].filter(Boolean).join(' ') }
})

/** Desktop right pane: the issue as it fills in. */
export const issueCount = states([
  ['1 event', BEATS.error],
  ['12 events', 1900],
  ['42 events', 2350],
])

/** The frame, minified until the source map is matched, then the file you wrote. */
export const frameFn = states([
  ['n()', BEATS.error],
  ['applyCoupon()', BEATS.mapped],
])

export const frameLoc = states([
  ['app.js:1:48213', BEATS.error],
  ['checkout.stx:42', BEATS.mapped],
])

export const issueStatus = statusStates([
  ['Unresolved', BEATS.error],
  ['Resolved in 2.14.1', BEATS.release],
])

/** The figures under the event stream, each stepping on the same clock as the rows above. */
export const streamStats = [
  { label: 'Release', states: states([['2.14.0', 0], ['2.14.1', BEATS.release]]) },
  { label: 'Frames mapped', states: states([['0 of 1', 0], ['1 of 1', BEATS.mapped]]) },
  { label: 'Open issues', states: states([['0', 0], ['1', BEATS.error], ['2', BEATS.api], ['1', BEATS.release]]) },
]

/** The breadcrumbs the browser SDK kept, leading up to the throw. */
export const breadcrumbs: TimedLine[] = [
  ['nav', '/checkout', BEATS.error + 150],
  ['fetch', 'GET /api/cart 200', BEATS.error + 300],
  ['click', 'Apply coupon', BEATS.error + 450],
].map(([kind, text, delay]) => {
  const line = timed(`<span class="hero-crumb-kind">${kind}</span><span class="hero-crumb-text">${escapeHtml(String(text))}</span>`, Number(delay), 'hero-crumb')
  return { ...line, text: `${kind} ${text}` }
})

/** The code frame around line 42, and the fix that shipped in 2.14.1. */
const DIFF: Array<[DiffSign, string, number]> = [
  [' ', 'const cart = useCart()', BEATS.mapped + 150],
  ['-', 'cart.total * rate', BEATS.mapped + 300],
  ['+', '(cart?.total ?? 0) * rate', BEATS.fix],
]

export const codeFrame: TimedLine[] = DIFF.map(([sign, code, delay]) => {
  const tone = sign === '+' ? 'add' : sign === '-' ? 'del' : 'ctx'
  return timed(highlightDiff(sign, code), delay, `diff-line diff-line--${tone}`)
})

/** Phone: the issue list in a mobile browser, on the same clock. */
export const phoneIssues = [
  {
    title: 'TypeError: cart is undefined',
    where: 'checkout.stx:42',
    count: states([['1', BEATS.error], ['12', 1900], ['42', 2350]]),
    status: statusStates([['New', BEATS.error], ['Resolved', BEATS.release]]),
  },
  {
    title: 'POST /api/cart 500',
    where: 'routes/cart.ts',
    count: states([['1', BEATS.api], ['7', 2600]]),
    status: statusStates([['New', BEATS.api]]),
  },
  {
    title: 'ResizeObserver loop limit',
    where: 'ignored',
    count: states([['318', 0]]),
    status: statusStates([['Ignored', 0]]),
  },
]

export const phoneAlert: TimedLine[] = [
  timed('New issue in checkout', BEATS.alert, 'phone-mail-title'),
  timed('TypeError, checkout.stx:42', BEATS.alert + 250, 'phone-mail-body'),
]

/** When the Slack card slides in, as the inline style the CSS reads. */
export const phoneAlertStyle = `--in:${BEATS.alert}ms`

/** The install line under the hero CTAs: the real package. */
export const heroSnippet = 'bun add @bughq/sdk'
export const heroSnippetHtml = highlightCli(heroSnippet)

/** Where BugHQ already captures. */
export const platforms = [
  { icon: 'i-hugeicons-typescript-01', label: 'TypeScript and Stacks' },
  { icon: 'i-hugeicons-java-script', label: 'Browser JavaScript' },
  { icon: 'i-hugeicons-php', label: 'PHP and Laravel' },
  { icon: 'i-hugeicons-apple', label: 'iOS and macOS' },
  { icon: 'i-hugeicons-android', label: 'Android' },
]

// Band: SDK integration tabs

type Lang = 'ts' | 'php' | 'cli' | 'env'

function render(lang: Lang, line: string): string {
  if (lang === 'ts')
    return highlightTs(line)
  if (lang === 'php')
    return highlightPhp(line)
  if (lang === 'env')
    return highlightEnv(line)
  return highlightCli(line)
}

export interface IntegrationTab {
  id: string
  label: string
  icon: string
  title: string
  lead: string
  points: string[]
  panelTitle: string
  lines: TimedLine[]
  href: string
}

function lines(list: Array<[Lang, string]>): TimedLine[] {
  return list.map(([lang, line], index) => timed(render(lang, line), 120 + index * 140, lang))
}

export const integrationTabs: IntegrationTab[] = [
  {
    id: 'stacks',
    label: 'Stacks / TS',
    icon: 'i-hugeicons-typescript-01',
    title: 'Built into the stack you already run.',
    lead: 'Stacks apps report server exceptions and stx rendering failures, with lower-severity logs kept as breadcrumbs.',
    points: ['bun add @bughq/stacks, or @bughq/stx', 'Logs become breadcrumbs for the next error', 'Manual capture for errors you handle'],
    panelTitle: 'app/Jobs/ProcessCheckout.ts',
    lines: lines([
      ['ts', 'import { captureException } from \'@bughq/stacks\''],
      ['ts', ''],
      ['ts', 'try {'],
      ['ts', '  await processCheckout()'],
      ['ts', '}'],
      ['ts', 'catch (error) {'],
      ['ts', '  captureException(error, { job: \'checkout\' })'],
      ['ts', '  throw error'],
      ['ts', '}'],
    ]),
    href: '/docs',
  },
  {
    id: 'browser',
    label: 'Browser JS',
    icon: 'i-hugeicons-java-script',
    title: 'One init call, every uncaught error.',
    lead: 'The SDK listens for uncaught errors and unhandled rejections, tagged with the release and environment you set.',
    points: ['Uncaught errors and rejections, on their own', 'A release on every event, for regressions', 'beforeSend to drop noise or scrub fields'],
    panelTitle: 'src/main.ts',
    lines: lines([
      ['ts', 'import { bughq } from \'@bughq/sdk\''],
      ['ts', ''],
      ['ts', 'bughq.init({'],
      ['ts', '  key: \'bughq_your_project_key\','],
      ['ts', '  release: \'checkout@2.14.0\','],
      ['ts', '  environment: \'production\','],
      ['ts', '})'],
    ]),
    href: '/features/capture',
  },
  {
    id: 'laravel',
    label: 'Laravel / PHP',
    icon: 'i-hugeicons-php',
    title: 'Laravel exceptions, in the same inbox.',
    lead: 'The Laravel package hooks the framework exception lifecycle, and the facade reports the failures you handle.',
    points: ['composer require bughq/bughq-laravel', 'SQL queries and logs as breadcrumbs', 'BugHQ::captureException for handled errors'],
    panelTitle: '.env and app/Jobs/ChargeOrder.php',
    lines: lines([
      ['cli', 'composer require bughq/bughq-laravel'],
      ['env', 'BUGHQ_KEY=bughq_your_project_key'],
      ['env', 'BUGHQ_RELEASE=checkout@2.14.0'],
      ['php', ''],
      ['php', 'catch (Throwable $e) {'],
      ['php', '    BugHQ::setTag(\'order\', $order->id);'],
      ['php', '    BugHQ::captureException($e);'],
      ['php', '}'],
    ]),
    href: '/use-cases/backend',
  },
  {
    id: 'bun',
    label: 'Bun',
    icon: 'i-hugeicons-computer-terminal-01',
    title: 'Server errors, from Bun.serve.',
    lead: 'The same SDK runs in Bun. Hand it whatever your server\'s error handler receives, and answer the request as usual.',
    points: ['One package for browser and server', 'Same release string on both sides', 'Context like the route travels with it'],
    panelTitle: 'server.ts',
    lines: lines([
      ['ts', 'import { bughq, captureException } from \'@bughq/sdk\''],
      ['ts', 'bughq.init({ key: \'bughq_your_project_key\' })'],
      ['ts', ''],
      ['ts', 'Bun.serve({'],
      ['ts', '  fetch: app.fetch,'],
      ['ts', '  error(error) {'],
      ['ts', '    captureException(error, { route: \'/api/cart\' })'],
      ['ts', '    return new Response(\'Server error\', { status: 500 })'],
      ['ts', '  },'],
      ['ts', '})'],
    ]),
    href: '/use-cases/backend',
  },
  {
    id: 'native',
    label: 'Native',
    icon: 'i-hugeicons-smart-phone-01',
    title: 'Crashes from iOS, Android and the desktop.',
    lead: 'Craft apps report native crashes and sessions. Release builds upload their symbols, so a frame reads as a function again.',
    points: ['iOS, Android, macOS, Windows and Linux', 'dSYM and R8 mappings uploaded from CI', 'Crash-free sessions for every release'],
    panelTitle: 'config/mobile.ts',
    lines: lines([
      ['ts', 'export default {'],
      ['ts', '  crashReporting: { host: \'https://bughq.org\' },'],
      ['ts', '  ios: {'],
      ['ts', '    crashReporting: { key: env.BUGHQ_IOS_KEY },'],
      ['ts', '  },'],
      ['ts', '  android: {'],
      ['ts', '    crashReporting: { key: env.BUGHQ_ANDROID_KEY },'],
      ['ts', '  },'],
      ['ts', '} satisfies MobileConfig'],
    ]),
    href: '/use-cases/mobile',
  },
]

// Band: the six-step workflow

export interface WorkflowStep {
  id: string
  /** Two-digit position, shown beside the title. */
  num: string
  title: string
  text: string
  command: string
  paneTitle: string
  output: TimedLine[]
}

function out(list: Array<[EventLine, number]>): TimedLine[] {
  return list.map(([line, delay]) => timed(highlightEvent(line), delay, `evt evt--${line.tone}`))
}

const WORKFLOW: Array<Omit<WorkflowStep, 'num'>> = [
  {
    id: 'install',
    title: 'Install the SDK',
    text: 'One package and one init call at your entry point, with the key from your project settings.',
    command: highlightCli('bun add @bughq/sdk'),
    paneTitle: 'First deploy',
    output: out([
      [evt('ADD', '@bughq/sdk', '0.3.0', '', 'ok'), 120],
      [evt('INIT', 'key from project settings', 'ok', '', 'ok'), 420],
      [evt('LISTEN', 'error, unhandledrejection', 'on', '', 'info'), 720],
    ]),
  },
  {
    id: 'release',
    title: 'Name every release',
    text: 'The same release string in the browser, the server and every upload, so a regression names its own deploy.',
    command: highlightTs('release: process.env.APP_RELEASE,'),
    paneTitle: 'Releases',
    output: out([
      [evt('RELEASE', 'checkout@2.14.0', 'tagged', '', 'info'), 120],
      [evt('ENV', 'production', 'tagged', '', 'info'), 420],
      [evt('ENV', 'staging, kept apart', 'tagged', '', 'info'), 720],
    ]),
  },
  {
    id: 'sourcemaps',
    title: 'Upload source maps',
    text: 'From CI, with an upload token. Every minified frame resolves to your file, function and line.',
    command: highlightCli('gzip -c dist/assets/app.js.map | curl -X POST --data-binary @-'),
    paneTitle: 'POST /api/debug-files',
    output: out([
      [evt('UPLOAD', 'assets/app.js.map', '201', '2.14.0', 'ok'), 120],
      [evt('BEFORE', 'n app.js:1:48213', 'min', '', 'warn'), 420],
      [evt('AFTER', 'applyCoupon checkout.stx:42', 'mapped', '', 'ok'), 720],
    ]),
  },
  {
    id: 'capture',
    title: 'Group by fingerprint',
    text: 'The same fault folds into one issue with a live count and the users it reached, not a wall of events.',
    command: highlightTs('fingerprint(errorType, message, stack)'),
    paneTitle: 'Issues',
    output: out([
      [evt('ERROR', 'TypeError, browser', 'new', '', 'error'), 120],
      [evt('GROUP', '42 events, 1 issue', '17 users', '', 'info'), 420],
      [evt('CRUMB', 'clicked Apply coupon', 'kept', '', 'info'), 720],
    ]),
  },
  {
    id: 'alert',
    title: 'Get told once',
    text: 'Slack, Discord or email when an issue is new or comes back. Delivery sits outside the ingest path.',
    command: highlightCli('alerts: new issue, regression'),
    paneTitle: 'Notifications',
    output: out([
      [evt('ALERT', 'new issue to Slack #oncall', 'sent', '', 'warn'), 120],
      [evt('SKIP', 'known issue, 41 repeats', 'quiet', '', 'ok'), 420],
      [evt('ALERT', 'regression to Discord', 'armed', '', 'info'), 720],
    ]),
  },
  {
    id: 'resolve',
    title: 'Resolve in a release',
    text: 'Mark it fixed in the next release. Late events from old tabs stay resolved; a newer release reopens it.',
    command: highlightTs('resolved_in_release: \'next\''),
    paneTitle: 'After the deploy',
    output: out([
      [evt('DEPLOY', 'checkout@2.14.1', 'live', '', 'info'), 120],
      [evt('EVENT', 'from 2.14.0, old tab', 'kept', '', 'ok'), 420],
      [evt('STATUS', 'Resolved in 2.14.1', 'done', '', 'ok'), 720],
    ]),
  },
]

export const workflowSteps: WorkflowStep[] = WORKFLOW.map((step, index) => ({ ...step, num: String(index + 1).padStart(2, '0') }))

// Band: pillars

export const pillars = [
  { icon: 'i-hugeicons-layers-01', title: 'Grouping', text: 'One issue per fault, with a count and the users it hit.', href: '/features/grouping' },
  { icon: 'i-hugeicons-route-01', title: 'Breadcrumbs', text: 'The clicks, requests and logs that led up to it.', href: '/features/capture' },
  { icon: 'i-hugeicons-file-code', title: 'Source maps', text: 'Minified frames back to your file and line.', href: '/features/stack-traces' },
  { icon: 'i-hugeicons-git-branch', title: 'Releases', text: 'Every event names its release and environment.', href: '/features/releases' },
  { icon: 'i-hugeicons-notification-03', title: 'Alerts', text: 'New issues and regressions, to Slack or Discord.', href: '/features/alerts' },
  { icon: 'i-hugeicons-smart-phone-01', title: 'Native crashes', text: 'iOS, Android and desktop, symbolicated.', href: '/use-cases/mobile' },
  { icon: 'i-hugeicons-database', title: 'Self-hosted', text: 'Open source, on your own PostgreSQL.', href: '/features/self-host' },
  { icon: 'i-hugeicons-source-code', title: 'Part of HQ', text: 'buddy hq:connect hands a Stacks app its key.', href: '/docs' },
]

// Band: FAQ (also the FAQPage structured data)

export const faqs = [
  { q: 'Can I keep using my Sentry SDK?', a: 'Yes. BugHQ accepts the Sentry envelope and store endpoints, so an existing Sentry SDK can point its DSN at your BugHQ project.' },
  { q: 'How do minified stack traces become readable?', a: 'Upload each script\'s source map from CI with an upload token. BugHQ rewrites every frame to the original file, function and line.' },
  { q: 'Will I get paged for the same error all day?', a: 'No. Alerts fire when an issue is new or regresses after it was resolved. Repeats of a known issue only raise its count.' },
  { q: 'What happens when a fixed bug comes back?', a: 'An issue resolved in a release reopens as a regression when a newer release reports it, and can alert the project again.' },
  { q: 'Can I host it myself?', a: 'Yes. BugHQ is MIT licensed and runs on your own server with PostgreSQL, so stack data never leaves your infrastructure.' },
]
