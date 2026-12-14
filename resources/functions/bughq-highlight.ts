/**
 * Shared zero-dependency syntax highlighter for BugHQ across native macOS,
 * native mobile (iOS/Android), webview desktop, and web views.
 *
 * Emits structured tokens with semantic kinds and accessible colors (for native
 * `<Text>` runs) as well as safe escaped HTML using BugHQ's `.tok-*` CSS classes
 * (so web views follow Light/Dark `--stx-syntax-*` theme variables automatically).
 */

export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'type'
  | 'function'
  | 'property'
  | 'operator'
  | 'error'
  | 'location'
  | 'muted'

export interface HighlightToken {
  text: string
  kind: TokenKind
  color: string
}

export interface HighlightedCodeLine {
  number: number
  text: string
  isError?: boolean
  tokens: HighlightToken[]
}

export interface HighlightedStackLine {
  number: number
  kind: 'header' | 'cause' | 'app-frame' | 'vendor-frame' | 'plain'
  tokens: HighlightToken[]
}

export type HighlightLanguage =
  | 'typescript'
  | 'javascript'
  | 'swift'
  | 'kotlin'
  | 'php'
  | 'python'
  | 'go'
  | 'rust'
  | 'zig'
  | 'ruby'
  | 'java'
  | 'csharp'
  | 'cpp'
  | 'yaml'
  | 'toml'
  | 'css'
  | 'html'
  | 'json'
  | 'sql'
  | 'bash'
  | 'plain'

export interface HighlightedDiffLine {
  number: number
  kind: 'add' | 'del' | 'hunk' | 'header' | 'context'
  text: string
  color: string
  bg: string
}

const TOKEN_COLORS: Record<TokenKind, string> = {
  plain: 'label',
  keyword: '#c084fc',
  string: '#34d399',
  number: '#f59e0b',
  comment: '#71717a',
  type: '#38bdf8',
  function: '#60a5fa',
  property: '#a78bfa',
  operator: '#94a3b8',
  error: '#D7585E',
  location: '#fb923c',
  muted: 'secondaryLabel',
}

const TOKEN_CSS_CLASSES: Record<TokenKind, string> = {
  plain: '',
  keyword: 'tok-keyword',
  string: 'tok-string',
  number: 'tok-numeric',
  comment: 'tok-comment',
  type: 'tok-type',
  function: 'tok-function',
  property: 'tok-attribute',
  operator: 'tok-operator',
  error: 'text-rose-500 font-semibold',
  location: 'text-amber-500 font-semibold',
  muted: 'opacity-60',
}

export function tokenCssClass(kind: TokenKind): string {
  return TOKEN_CSS_CLASSES[kind] || ''
}

const KEYWORDS_COMMON = new Set([
  'actor', 'async', 'await', 'break', 'case', 'catch', 'class', 'comptime', 'const', 'continue',
  'crate', 'default', 'defer', 'def', 'delete', 'do', 'elif', 'else', 'end', 'ensure', 'enum',
  'errdefer', 'export', 'extends', 'false', 'final', 'finally', 'fn', 'for', 'from', 'func',
  'function', 'guard', 'if', 'impl', 'implements', 'import', 'in', 'init', 'instanceof', 'interface',
  'is', 'let', 'match', 'module', 'mut', 'new', 'nil', 'None', 'null', 'override', 'package',
  'private', 'protected', 'protocol', 'pub', 'public', 'raise', 'readonly', 'rescue', 'return',
  'satisfies', 'select', 'self', 'static', 'struct', 'super', 'switch', 'this', 'throw', 'throws',
  'trait', 'true', 'True', 'False', 'try', 'type', 'typeof', 'undefined', 'use', 'val', 'var',
  'void', 'where', 'while', 'with', 'yield', 'FROM', 'SELECT', 'WHERE', 'JOIN', 'LEFT', 'RIGHT',
  'ON', 'AND', 'OR', 'ORDER', 'BY', 'LIMIT', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'GROUP', 'AS', 'DISTINCT', 'NULL', 'NOT', 'IN', 'EXISTS',
])

const VENDOR_RE = /node_modules|node:internal|[\\/]vendor[\\/]|\.pantry[\\/]|[\\/]\.next[\\/]server|[\\/]site-packages[\\/]|[\\/]dist-packages[\\/]|[\\/]usr[\\/]lib[\\/]python|[\\/]go[\\/]src[\\/]runtime[\\/]|libsystem_|AppKit|UIKit|CoreFoundation|Foundation\.framework/i

function tok(text: string, kind: TokenKind): HighlightToken {
  return { text, kind, color: TOKEN_COLORS[kind] }
}

export function detectCodeLanguage(filePath: string | null | undefined): HighlightLanguage {
  const clean = String(filePath || '').toLowerCase().replace(/[?#].*$/, '')
  if (/\.(?:ts|tsx|mts|cts)$/.test(clean))
    return 'typescript'
  if (/\.(?:js|jsx|mjs|cjs)$/.test(clean))
    return 'javascript'
  if (/\.swift$/.test(clean))
    return 'swift'
  if (/\.kts?$/.test(clean))
    return 'kotlin'
  if (/\.php$/.test(clean))
    return 'php'
  if (/\.py$/.test(clean))
    return 'python'
  if (/\.go$/.test(clean))
    return 'go'
  if (/\.rs$/.test(clean))
    return 'rust'
  if (/\.zig$/.test(clean))
    return 'zig'
  if (/\.rb$/.test(clean))
    return 'ruby'
  if (/\.java$/.test(clean))
    return 'java'
  if (/\.cs$/.test(clean))
    return 'csharp'
  if (/\.(?:c|h|cc|cpp|cxx|hpp|mm?)$/.test(clean))
    return 'cpp'
  if (/\.ya?ml$/.test(clean))
    return 'yaml'
  if (/\.toml$/.test(clean))
    return 'toml'
  if (/\.(?:css|scss|less)$/.test(clean))
    return 'css'
  if (/\.(?:stx|html|htm|vue|xml|svg)$/.test(clean))
    return 'html'
  if (/\.jsonc?$/.test(clean))
    return 'json'
  if (/\.sql$/.test(clean))
    return 'sql'
  if (/\.(?:sh|bash|zsh)$/.test(clean))
    return 'bash'
  return 'plain'
}

export function tokenizeCodeLine(line: string, language: HighlightLanguage = 'typescript'): HighlightToken[] {
  if (!line)
    return [tok(' ', 'plain')]

  const tokens: HighlightToken[] = []
  let i = 0
  const len = line.length
  const hashComment = language === 'python' || language === 'bash' || language === 'php' || language === 'ruby' || language === 'yaml' || language === 'toml'

  while (i < len) {
    const ch = line[i]!
    const next = line[i + 1] ?? ''

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      let end = i + 1
      while (end < len && (line[end] === ' ' || line[end] === '\t'))
        end++
      tokens.push(tok(line.slice(i, end), 'plain'))
      i = end
      continue
    }

    // Line comments
    if ((ch === '/' && next === '/' && language !== 'json' && language !== 'bash')
      || (ch === '#' && hashComment)
      || (ch === '-' && next === '-' && language === 'sql')) {
      tokens.push(tok(line.slice(i), 'comment'))
      break
    }

    // Block comment inline
    if (ch === '/' && next === '*') {
      const endIdx = line.indexOf('*/', i + 2)
      const end = endIdx >= 0 ? endIdx + 2 : len
      tokens.push(tok(line.slice(i, end), 'comment'))
      i = end
      continue
    }

    // Strings
    if (ch === '"' || ch === '\'' || ch === '`') {
      const quote = ch
      let end = i + 1
      while (end < len) {
        if (line[end] === '\\') {
          end += 2
          continue
        }
        if (line[end] === quote) {
          end++
          break
        }
        end++
      }
      const literal = line.slice(i, end)
      // JSON property key detection: `"key":`
      if (language === 'json' && quote === '"') {
        let look = end
        while (look < len && (line[look] === ' ' || line[look] === '\t'))
          look++
        tokens.push(tok(literal, line[look] === ':' ? 'property' : 'string'))
      }
      else {
        tokens.push(tok(literal, 'string'))
      }
      i = end
      continue
    }

    // Numbers
    if (/\d/.test(ch) && (i === 0 || !/[A-Za-z_$]/.test(line[i - 1]!))) {
      let end = i + 1
      while (end < len && /[\d._xXa-fA-F]/.test(line[end]!))
        end++
      tokens.push(tok(line.slice(i, end), 'number'))
      i = end
      continue
    }

    // HTML/STX tags
    if (language === 'html' && ch === '<') {
      const tagMatch = line.slice(i).match(/^<\/?[A-Za-z][A-Za-z0-9:-]*/)
      if (tagMatch) {
        tokens.push(tok(tagMatch[0], 'keyword'))
        i += tagMatch[0].length
        continue
      }
    }

    // Identifiers, keywords, types, function calls
    if (/[A-Za-z_$@]/.test(ch)) {
      let end = i + 1
      while (end < len && /[A-Za-z0-9_$-]/.test(line[end]!))
        end++
      const word = line.slice(i, end)
      if (word.startsWith('@') && language === 'html') {
        tokens.push(tok(word, 'keyword'))
      }
      else if (KEYWORDS_COMMON.has(word)) {
        tokens.push(tok(word, 'keyword'))
      }
      else if (line[end] === '(') {
        tokens.push(tok(word, 'function'))
      }
      else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push(tok(word, 'type'))
      }
      else if (i > 0 && line[i - 1] === '.') {
        tokens.push(tok(word, 'property'))
      }
      else {
        tokens.push(tok(word, 'plain'))
      }
      i = end
      continue
    }

    // Operators & punctuation
    let end = i + 1
    while (end < len && /[=<>!+\-*/%&|^~?:;,.()[\]{}]/.test(line[end]!))
      end++
    tokens.push(tok(line.slice(i, end), 'operator'))
    i = end
  }

  return tokens
}

export function tokenizeCodeSnippet(
  code: string,
  language: HighlightLanguage = 'typescript',
  startLine = 1,
  errorLine?: number,
): HighlightedCodeLine[] {
  return String(code || '').split(/\r?\n/).map((text, idx) => {
    const number = startLine + idx
    return {
      number,
      text,
      isError: errorLine != null && number === errorLine,
      tokens: tokenizeCodeLine(text, language),
    }
  })
}

export function tokenizeJson(value: unknown, maxLines = 120): HighlightedCodeLine[] {
  let formatted = ''
  if (typeof value === 'string') {
    try {
      formatted = JSON.stringify(JSON.parse(value), null, 2)
    }
    catch {
      formatted = value
    }
  }
  else {
    try {
      formatted = JSON.stringify(value, null, 2) ?? ''
    }
    catch {
      formatted = String(value ?? '')
    }
  }
  const lines = formatted.split('\n')
  const sliced = lines.length > maxLines ? [...lines.slice(0, maxLines), `... (${lines.length - maxLines} more lines)`] : lines
  return sliced.map((text, idx) => ({
    number: idx + 1,
    text,
    tokens: tokenizeCodeLine(text, 'json'),
  }))
}

function tokenizeFrameLocation(loc: string, isVendor: boolean): HighlightToken[] {
  const m = loc.match(/^(.*?):(\d+)(?::(\d+))?$/)
  if (!m)
    return [tok(loc, isVendor ? 'muted' : 'string')]
  const fullPath = m[1] ?? ''
  const linePart = `:${m[2]}${m[3] ? `:${m[3]}` : ''}`
  const slash = Math.max(fullPath.lastIndexOf('/'), fullPath.lastIndexOf('\\'))
  const dir = slash >= 0 ? fullPath.slice(0, slash + 1) : ''
  const base = slash >= 0 ? fullPath.slice(slash + 1) : fullPath
  const out: HighlightToken[] = []
  if (dir)
    out.push(tok(dir, 'muted'))
  if (base)
    out.push(tok(base, isVendor ? 'muted' : 'string'))
  out.push(tok(linePart, isVendor ? 'muted' : 'location'))
  return out
}

export function tokenizeStackTrace(stack: string | null | undefined): HighlightedStackLine[] {
  const raw = String(stack || '').trim()
  if (!raw)
    return []

  return raw.split(/\r?\n/).map((rawLine, idx) => {
    const number = idx + 1
    const line = rawLine.replace(/\s+$/, '')
    if (!line.trim())
      return { number, kind: 'plain', tokens: [tok(' ', 'plain')] }

    // Caused by: ErrorType: message
    const cause = line.match(/^(\s*Caused by:\s*)([^:]+?)(?::\s*(.*))?$/i)
    if (cause) {
      const tokens: HighlightToken[] = [
        tok(cause[1] ?? 'Caused by: ', 'location'),
        tok(cause[2] ?? 'Error', 'error'),
      ]
      if (cause[3]) {
        tokens.push(tok(': ', 'operator'))
        tokens.push(tok(cause[3], 'plain'))
      }
      return { number, kind: 'cause', tokens }
    }

    // Zig stack frame: `/path/to/file.zig:42:19: 0x104a in handle (app)`
    const zigFrame = line.match(/^(\s*)([^\s:]+\.zig:\d+:\d+)(:\s+0x[0-9a-f]+\s+in\s+)([^\s(]+)(.*)$/i)
    if (zigFrame) {
      const loc = zigFrame[2] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          ...(zigFrame[1] ? [tok(zigFrame[1], 'plain')] : []),
          ...tokenizeFrameLocation(loc, vendor),
          tok(zigFrame[3] ?? ' in ', 'muted'),
          tok(zigFrame[4] ?? '', vendor ? 'muted' : 'function'),
          ...(zigFrame[5] ? [tok(zigFrame[5], 'muted')] : []),
        ],
      }
    }

    // Ruby / Rails frame: `app/controllers/orders_controller.rb:88:in `create'`
    const rubyFrame = line.match(/^(\s*(?:from\s+)?)([^\s:]+\.rb:\d+)(:in\s+[`'])([^`']+)([`']\s*)$/i)
    if (rubyFrame) {
      const loc = rubyFrame[2] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          ...(rubyFrame[1] ? [tok(rubyFrame[1], 'muted')] : []),
          ...tokenizeFrameLocation(loc, vendor),
          tok(rubyFrame[3] ?? ':in `', 'operator'),
          tok(rubyFrame[4] ?? '', vendor ? 'muted' : 'function'),
          tok(rubyFrame[5] ?? '\'', 'operator'),
        ],
      }
    }

    // Rust backtrace numbered function header: `   0: my_crate::orders::charge`
    const rustFunc = line.match(/^(\s*\d+:\s+(?:0x[0-9a-f]+\s+-\s+)?)([a-zA-Z0-9_<>:]+(?:::[a-zA-Z0-9_<>:{}]+)+)\s*$/)
    if (rustFunc) {
      const fnName = rustFunc[2] ?? ''
      const vendor = /^(?:std|core|alloc|tokio|rust_begin_unwind)::/i.test(fnName)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(rustFunc[1] ?? '', 'muted'),
          tok(fnName, vendor ? 'muted' : 'function'),
        ],
      }
    }

    // Rust backtrace location line: `             at ./src/orders.rs:42:13`
    const rustLoc = line.match(/^(\s*at\s+)([^\s:]+\.rs:\d+(?::\d+)?)\s*$/i)
    if (rustLoc) {
      const loc = rustLoc[2] ?? ''
      const vendor = VENDOR_RE.test(loc) || /\/rustc\/|\.cargo\/registry\//i.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(rustLoc[1] ?? '  at ', 'muted'),
          ...tokenizeFrameLocation(loc, vendor),
        ],
      }
    }

    // Swift / Apple crash frame: `0   MyApp  0x0000000104a1b2c0 MyApp.OrderView.submit() + 120 (OrderView.swift:42)`
    const swiftFrame = line.match(/^(\s*\d+\s+\S+\s+0x[0-9a-f]+\s+)(.+?)(\s+\+\s+\d+)?(\s+\()([^:()\s]+:\d+(?::\d+)?)(\)\s*)$/i)
    if (swiftFrame) {
      const loc = swiftFrame[5] ?? ''
      const vendor = VENDOR_RE.test(line)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(swiftFrame[1] ?? '', 'muted'),
          tok(swiftFrame[2] ?? '', vendor ? 'muted' : 'function'),
          ...(swiftFrame[3] ? [tok(swiftFrame[3], 'muted')] : []),
          tok(swiftFrame[4] ?? ' (', 'operator'),
          ...tokenizeFrameLocation(loc, vendor),
          tok(swiftFrame[6] ?? ')', 'operator'),
        ],
      }
    }

    // Python frame: `  File "/app/views.py", line 42, in handle_request`
    const pyFrame = line.match(/^(\s*File\s+")([^"]+)(")(,\s*line\s+)(\d+)(?:(,\s*in\s+)(.+))?$/)
    if (pyFrame) {
      const file = pyFrame[2] ?? ''
      const vendor = VENDOR_RE.test(file)
      const tokens: HighlightToken[] = [
        tok(pyFrame[1] ?? '  File "', 'muted'),
        ...tokenizeFrameLocation(`${file}:${pyFrame[5] ?? '1'}`, vendor).slice(0, -1),
        tok(pyFrame[3] ?? '"', 'muted'),
        tok(pyFrame[4] ?? ', line ', 'muted'),
        tok(pyFrame[5] ?? '', vendor ? 'muted' : 'location'),
      ]
      if (pyFrame[6] && pyFrame[7]) {
        tokens.push(tok(pyFrame[6], 'muted'))
        tokens.push(tok(pyFrame[7], vendor ? 'muted' : 'function'))
      }
      return { number, kind: vendor ? 'vendor-frame' : 'app-frame', tokens }
    }

    // PHP frame: `#0 /var/www/app/Order.php(42): OrderService->charge()`
    const phpFrame = line.match(/^(\s*#\d+\s+)([^(\s]+)(\()(\d+)(\):\s*)(.+)$/)
    if (phpFrame) {
      const file = phpFrame[2] ?? ''
      const vendor = VENDOR_RE.test(file)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(phpFrame[1] ?? '#0 ', 'muted'),
          tok(file, vendor ? 'muted' : 'string'),
          tok(phpFrame[3] ?? '(', 'operator'),
          tok(phpFrame[4] ?? '', vendor ? 'muted' : 'location'),
          tok(phpFrame[5] ?? '): ', 'operator'),
          tok(phpFrame[6] ?? '', vendor ? 'muted' : 'function'),
        ],
      }
    }

    // Go file frame: `\t/app/main.go:42 +0x1a`
    const goFile = line.match(/^(\s+)([^\s:]+\.go:\d+)(\s+\+0x[0-9a-f]+)?$/i)
    if (goFile) {
      const loc = goFile[2] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(goFile[1] ?? '\t', 'plain'),
          ...tokenizeFrameLocation(loc, vendor),
          ...(goFile[3] ? [tok(goFile[3], 'muted')] : []),
        ],
      }
    }

    // JS / TS / Native frame: `    at fnName (file:line:col)`
    const atParen = line.match(/^(\s*at\s+)(.*?)(\s+\()(.+)(\)\s*)$/)
    if (atParen) {
      const loc = atParen[4] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(atParen[1] ?? '  at ', 'muted'),
          tok(atParen[2] ?? '', vendor ? 'muted' : 'function'),
          tok(atParen[3] ?? ' (', 'operator'),
          ...tokenizeFrameLocation(loc, vendor),
          tok(atParen[5] ?? ')', 'operator'),
        ],
      }
    }

    // Bare `    at file:line:col`
    const atBare = line.match(/^(\s*at\s+)(.+?)\s*$/)
    if (atBare) {
      const loc = atBare[2] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          tok(atBare[1] ?? '  at ', 'muted'),
          ...tokenizeFrameLocation(loc, vendor),
        ],
      }
    }

    // Firefox / Safari: `fnName@file:line:col`
    const ffox = line.match(/^(\s*)([^@\s]+)(@)(.+)$/)
    if (ffox && idx > 0) {
      const loc = ffox[4] ?? ''
      const vendor = VENDOR_RE.test(loc)
      return {
        number,
        kind: vendor ? 'vendor-frame' : 'app-frame',
        tokens: [
          ...(ffox[1] ? [tok(ffox[1], 'plain')] : []),
          tok(ffox[2] ?? '', vendor ? 'muted' : 'function'),
          tok('@', 'operator'),
          ...tokenizeFrameLocation(loc, vendor),
        ],
      }
    }

    // Header line: `RangeError: message`
    if (idx === 0 || /^[A-Z][A-Za-z0-9_$.]*(?:Error|Exception|Fault|Panic|Trap|Signal)\b/.test(line.trim())) {
      const colon = line.indexOf(': ')
      if (colon > 0) {
        return {
          number,
          kind: 'header',
          tokens: [
            tok(line.slice(0, colon), 'error'),
            tok(': ', 'operator'),
            tok(line.slice(colon + 2), 'plain'),
          ],
        }
      }
      return { number, kind: 'header', tokens: [tok(line, 'error')] }
    }

    return { number, kind: 'plain', tokens: tokenizeCodeLine(line, 'plain') }
  })
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function tokensToHtml(tokens: HighlightToken[]): string {
  return tokens.map((t) => {
    const escaped = escapeHtml(t.text)
    const cls = TOKEN_CSS_CLASSES[t.kind]
    return cls ? `<span class="${cls}">${escaped}</span>` : escaped
  }).join('')
}

export function stackTraceToHtml(stack: string | null | undefined): string {
  return tokenizeStackTrace(stack).map((line) => {
    const rowCls = line.kind === 'vendor-frame' ? 'opacity-60' : ''
    const inner = tokensToHtml(line.tokens)
    return rowCls ? `<span class="${rowCls}">${inner}</span>` : inner
  }).join('\n')
}

export function tokenizeDiffLines(diffText: string | null | undefined, maxLines = 80): HighlightedDiffLine[] {
  const raw = String(diffText || '').replace(/\r\n/g, '\n').trimEnd()
  if (!raw)
    return []
  const all = raw.split('\n')
  const sliced = all.length > maxLines ? [...all.slice(0, maxLines), `... (${all.length - maxLines} more diff lines)`] : all
  return sliced.map((text, idx) => {
    const number = idx + 1
    if (text.startsWith('+++') || text.startsWith('---') || text.startsWith('diff --git') || text.startsWith('index '))
      return { number, kind: 'header', text, color: '#a78bfa', bg: '' }
    if (text.startsWith('@@'))
      return { number, kind: 'hunk', text, color: '#38bdf8', bg: '#38bdf814' }
    if (text.startsWith('+'))
      return { number, kind: 'add', text, color: '#34d399', bg: '#0596691e' }
    if (text.startsWith('-'))
      return { number, kind: 'del', text, color: '#D7585E', bg: '#D7585E22' }
    return { number, kind: 'context', text: text || ' ', color: 'secondaryLabel', bg: '' }
  })
}
