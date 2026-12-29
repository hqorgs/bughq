/**
 * Server-side highlighters for the homepage's code, terminal and trace panels.
 *
 * The homepage animates its panels with CSS alone: every line is fully
 * rendered on the first frame and revealed with `clip-path` plus `steps()`.
 * That only works if the colouring happens here, on the server, because
 * slicing an HTML string in the browser while it types would split tags.
 *
 * These are lexers for display, one line at a time, not parsers. What they
 * must never do is mangle input, so each one escapes first and then wraps
 * tokens in `<span class="tok-*">`, which resources/data/home-css.ts colours
 * from the `--stx-syntax-*` variables the rest of the app's code samples use.
 */

/** Escape only what can open a tag or an entity. Quotes stay literal so strings still match. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** The binaries a homepage command can start with. */
const BINARIES = ['curl', 'buddy', 'bun', 'bunx', 'composer', 'gzip', 'symbols', 'php']

const CLI_TOKEN = new RegExp([
  '(#[^\\n]*$)', // trailing shell comment
  '(\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*")', // quoted string
  '(https?:\\/\\/[^\\s]+)', // url
  '(\\$[A-Z_][A-Z0-9_]*)', // environment variable
  '((?<![\\w-])--?[a-zA-Z][a-zA-Z0-9-]*(?:=[^\\s]+)?)', // flags
  `\\b(${BINARIES.join('|')})\\b`,
  '\\b([a-z]+:[a-z0-9:-]+)\\b', // namespaced subcommands (project:token)
].join('|'), 'gm')

/**
 * Shell and buddy commands. A quoted string or a URL wins over anything
 * inside it, so a flag-looking word in a header value is not coloured.
 */
export function highlightCli(command: string): string {
  return escapeHtml(command).replace(
    CLI_TOKEN,
    (match, comment, string, url, env, flag, bin, subcmd) => {
      if (comment)
        return `<span class="tok-com">${comment}</span>`
      if (string || url)
        return `<span class="tok-str">${match}</span>`
      if (env)
        return `<span class="tok-num">${env}</span>`
      if (flag)
        return `<span class="tok-flag">${flag}</span>`
      if (bin)
        return `<span class="tok-cmd">${bin}</span>`
      if (subcmd)
        return `<span class="tok-fn">${subcmd}</span>`
      return match
    },
  )
}

const TS_KEYWORDS = ['import', 'from', 'export', 'default', 'const', 'await', 'async', 'return', 'new', 'try', 'catch', 'throw']

const TS_TOKEN = new RegExp([
  '(\\/\\/.*$)', // line comment
  '(\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*"|`(?:[^`\\\\]|\\\\.)*`)', // string
  `\\b(${TS_KEYWORDS.join('|')})\\b`,
  '\\b(true|false|null|undefined)\\b',
  '\\b(\\d+(?:\\.\\d+)?)\\b',
  '([A-Za-z_$][\\w$]*)(?=\\s*\\??\\.?\\()', // a call
  '([A-Za-z_$][\\w$]*)(?=\\s*:)', // an object key
].join('|'), 'gm')

/** One line of TypeScript or JavaScript. */
export function highlightTs(line: string): string {
  return escapeHtml(line).replace(
    TS_TOKEN,
    (match, comment, string, keyword, constant, num, call, key) => {
      if (comment)
        return `<span class="tok-com">${comment}</span>`
      if (string)
        return `<span class="tok-str">${string}</span>`
      if (keyword)
        return `<span class="tok-cmd">${keyword}</span>`
      if (constant)
        return `<span class="tok-bool">${constant}</span>`
      if (num)
        return `<span class="tok-num">${num}</span>`
      if (call)
        return `<span class="tok-fn">${call}</span>`
      if (key)
        return `<span class="tok-prop">${key}</span>`
      return match
    },
  )
}

const PHP_KEYWORDS = ['try', 'catch', 'throw', 'new', 'return', 'use', 'function', 'fn', 'class', 'public']

const PHP_TOKEN = new RegExp([
  '(\\/\\/.*$|#.*$)', // line comment
  '(\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*")', // string
  '(\\$[A-Za-z_]\\w*)', // a variable
  `\\b(${PHP_KEYWORDS.join('|')})\\b`,
  '\\b([A-Z]\\w*)(?=::|\\b)', // a class name
  '([A-Za-z_]\\w*)(?=\\s*\\()', // a call
].join('|'), 'gm')

/** One line of PHP. Variables keep their `$`; class names read as types. */
export function highlightPhp(line: string): string {
  return escapeHtml(line).replace(
    PHP_TOKEN,
    (match, comment, string, variable, keyword, type, call) => {
      if (comment)
        return `<span class="tok-com">${comment}</span>`
      if (string)
        return `<span class="tok-str">${string}</span>`
      if (variable)
        return `<span class="tok-prop">${variable}</span>`
      if (keyword)
        return `<span class="tok-cmd">${keyword}</span>`
      if (type)
        return `<span class="tok-flag">${type}</span>`
      if (call)
        return `<span class="tok-fn">${call}</span>`
      return match
    },
  )
}

/** One `.env` line: `KEY=value`, or a `#` comment. */
export function highlightEnv(line: string): string {
  const escaped = escapeHtml(line)
  if (/^\s*#/.test(line))
    return `<span class="tok-com">${escaped}</span>`
  const eq = escaped.indexOf('=')
  if (eq < 1)
    return escaped
  return `<span class="tok-prop">${escaped.slice(0, eq)}</span><span class="tok-op">=</span><span class="tok-str">${escaped.slice(eq + 1)}</span>`
}

/** The sign a diff line carries. */
export type DiffSign = '+' | '-' | ' '

/**
 * One line of a unified diff, highlighted as TypeScript inside, with the
 * sign kept in its own span so the row can be tinted by class.
 */
export function highlightDiff(sign: DiffSign, code: string): string {
  const tone = sign === '+' ? 'add' : sign === '-' ? 'del' : 'ctx'
  return `<span class="diff-sign diff-sign--${tone}">${sign === ' ' ? '&nbsp;' : sign}</span>${highlightTs(code)}`
}

/** The tone an event row carries, which picks its badge colour. */
export type EventTone = 'ok' | 'info' | 'warn' | 'error'

export interface EventLine {
  /** `UPLOAD`, `DEPLOY`, `ERROR`, `ALERT`, or another short verb. */
  verb: string
  /** The file, the release, the error, or the message. */
  target: string
  /** A status code, a count, or a short verdict. */
  result: string
  /** A release, a time, or empty. */
  time: string
  tone: EventTone
}

/**
 * One row of the event stream: verb, target, result badge, and a short tail.
 * Each part is escaped on its own, so a path can carry any character.
 */
export function highlightEvent(line: EventLine): string {
  return `<span class="evt-verb">${escapeHtml(line.verb)}</span>`
    + `<span class="evt-target">${escapeHtml(line.target)}</span>`
    + `<span class="evt-badge evt-badge--${line.tone}">${escapeHtml(line.result)}</span>`
    + `<span class="evt-time">${escapeHtml(line.time)}</span>`
}

/** The visible text of a highlighted line, for character budgets and tests. */
export function visibleText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}
