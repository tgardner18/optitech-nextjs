/**
 * "Behind the Page" DXP Inspector: reads a GraphQL document for people.
 *
 * Graph queries arrive minified on one line, fragments first and the operation last. This splits a
 * document into its definitions, indents each one, and tokenises it for colouring. Pure and
 * client-safe: it never evaluates anything and only ever returns plain strings.
 */

export interface GqlDef {
  kind: 'operation' | 'fragment'
  /** Operation or fragment name ("Query" for an anonymous operation). */
  name: string
  /** Fragments: the type they apply to. */
  on: string | null
  /** The definition, indented. */
  text: string
  /** Number of fields in the selection (rough, for a "how big is this" hint). */
  fields: number
  /** True when the document was cut off inside this definition. */
  cut: boolean
}

export type TokenKind = 'kw' | 'var' | 'spread' | 'type' | 'dir' | 'str' | 'num' | 'punc' | 'field'
export interface GqlToken {
  kind: TokenKind
  text: string
}

/** Splits at top-level braces. A definition ends when its braces balance. */
function splitDefinitions(src: string): { text: string; cut: boolean }[] {
  const defs: { text: string; cut: boolean }[] = []
  let depth = 0
  let cursor = 0
  let inStr = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && depth > 0) {
      depth--
      if (depth === 0) {
        defs.push({ text: src.slice(cursor, i + 1).trim(), cut: false })
        cursor = i + 1
      }
    }
  }
  const rest = src.slice(cursor).replace(/\n…\s*$/, '').trim()
  if (depth > 0 && rest) defs.push({ text: rest, cut: true })
  return defs
}

const INLINE_MAX = 78

/** Index of the bracket that closes the one at `at`, or -1. Strings are skipped. */
function closerOf(s: string, at: number): number {
  let depth = 0
  let inStr = false
  for (let i = at; i < s.length; i++) {
    const ch = s[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '(' || ch === '{' || ch === '[') depth++
    else if (ch === ')' || ch === '}' || ch === ']') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** One argument (or variable definition), broken over lines only where it is too long to read in one. */
function prettyArg(arg: string): string[] {
  const lines: string[] = []
  let cur = ''
  let lvl = 0
  const push = () => {
    if (cur.trim()) lines.push('  '.repeat(lvl) + cur.trim())
    cur = ''
  }
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i]
    if (ch === '"') {
      const end = (() => {
        for (let j = i + 1; j < arg.length; j++) {
          if (arg[j] === '\\') j++
          else if (arg[j] === '"') return j
        }
        return arg.length - 1
      })()
      cur += arg.slice(i, end + 1)
      i = end
    } else if (ch === '{' || ch === '[') {
      const end = closerOf(arg, i)
      if (end > 0 && end - i <= 60) {
        cur += arg.slice(i, end + 1)
        i = end
      } else {
        cur += ch
        push()
        lvl++
      }
    } else if (ch === '}' || ch === ']') {
      push()
      lvl--
      cur = ch
    } else if (ch === ',') push()
    else cur += ch
  }
  push()
  return lines
}

/** The argument list of a field or a variable list, one argument per line. */
function splitArgs(inner: string): string[] {
  const parts: string[] = []
  let depth = 0
  let inStr = false
  let from = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '(' || ch === '{' || ch === '[') depth++
    else if (ch === ')' || ch === '}' || ch === ']') depth--
    else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(from, i))
      from = i + 1
    }
  }
  parts.push(inner.slice(from))
  return parts.map((p) => p.trim()).filter(Boolean)
}

/** Indent one definition. Selection sets put one field per line; arguments stay on the field's line. */
function indent(def: string): string {
  const out: string[] = []
  let line = ''
  let depth = 0
  let paren = 0
  let inStr = false
  const flush = () => {
    if (line.trim()) out.push('  '.repeat(Math.max(0, depth)) + line.trim())
    line = ''
  }
  const words = def.replace(/\s+/g, ' ')
  for (let i = 0; i < words.length; i++) {
    const ch = words[i]
    if (inStr) {
      line += ch
      if (ch === '\\') line += words[++i] ?? ''
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') {
      inStr = true
      line += ch
    } else if (ch === '(' && paren === 0) {
      const end = closerOf(words, i)
      const inner = end > i ? words.slice(i + 1, end) : ''
      if (end > i && (depth * 2 + line.length + inner.length + 2 <= INLINE_MAX || splitArgs(inner).length === 0)) {
        line += words.slice(i, end + 1)
        i = end
      } else if (end > i) {
        // Too long for one line: the field, then each argument on its own line, then the closing paren.
        line += '('
        flush()
        depth++
        for (const a of splitArgs(inner)) for (const l of prettyArg(a)) out.push('  '.repeat(depth) + l)
        depth--
        line = ')'
        i = end
      } else {
        line += ch
      }
    } else if (ch === '(') {
      paren++
      line += ch
    } else if (ch === ')') {
      paren--
      line += ch
    } else if (paren > 0) {
      line += ch
    } else if (ch === '{') {
      line = line.trimEnd() + ' {'
      flush()
      depth++
    } else if (ch === '}') {
      flush()
      depth--
      line = '}'
      flush()
    } else if (ch === ' ') {
      // A space inside a selection set separates fields, except where it glues "...on Type", "alias: field" or "@directive".
      const rest = words.slice(i + 1)
      const prev = line.trimEnd()
      const glue =
        depth === 0 ||
        /^\{/.test(rest) ||
        /^[@:]/.test(rest) ||
        /[:]$/.test(prev) ||
        /(^|\s)\.\.\.$/.test(prev) ||
        /(^|\s)\.\.\.on$/.test(prev) ||
        /(^|\s)on$/.test(prev) && /\.\.\./.test(prev)
      if (glue) line += ch
      else flush()
    } else {
      line += ch
    }
  }
  flush()
  return out.join('\n')
}

function summarise(text: string, cut: boolean): GqlDef {
  const head = text.split('{')[0]
  const frag = /^\s*fragment\s+([A-Za-z_]\w*)\s+on\s+([A-Za-z_]\w*)/.exec(head)
  const op = /^\s*(?:query|mutation|subscription)\s*([A-Za-z_]\w*)?/.exec(head)
  const fields = (text.match(/^\s+[A-Za-z_.@][^\n{}]*$/gm) ?? []).length + (text.match(/^\s+[A-Za-z_][^\n]*\{$/gm) ?? []).length
  return {
    kind: frag ? 'fragment' : 'operation',
    name: frag ? frag[1] : op?.[1] ?? 'Query',
    on: frag ? frag[2] : null,
    text,
    fields,
    cut,
  }
}

/** GraphQL comments run from # to the end of the line. Drop them (outside strings) before reflowing, or their words become fields. */
function stripComments(src: string): string {
  let out = ''
  let inStr = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      out += ch
      if (ch === '\\') out += src[++i] ?? ''
      else if (ch === '"') inStr = false
    } else if (ch === '"') {
      inStr = true
      out += ch
    } else if (ch === '#') {
      while (i < src.length && src[i] !== '\n') i++
      out += '\n'
    } else out += ch
  }
  return out
}

export function parseGraphql(src: string): GqlDef[] {
  if (!src.trim()) return []
  return splitDefinitions(stripComments(src)).map((d) => summarise(indent(d.text), d.cut))
}

const TOKEN = /("(?:[^"\\]|\\.)*")|(\$[A-Za-z_]\w*)|(\.\.\.\s?(?:on\s)?[A-Za-z_]\w*|\.\.\.)|(@[A-Za-z_]\w*)|(\b(?:fragment|query|mutation|subscription|on)\b)|(-?\d+(?:\.\d+)?)|([{}()[\]:,!=])|([A-Za-z_]\w*)/g

/** One indented line → coloured pieces. Whitespace is kept as untyped punctuation so nothing is lost. */
export function tokenizeLine(line: string): GqlToken[] {
  const out: GqlToken[] = []
  let last = 0
  let afterOn = false
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'punc', text: line.slice(last, at) })
    const text = m[0]
    let kind: TokenKind = 'field'
    if (m[1]) kind = 'str'
    else if (m[2]) kind = 'var'
    else if (m[3]) kind = 'spread'
    else if (m[4]) kind = 'dir'
    else if (m[5]) kind = 'kw'
    else if (m[6]) kind = 'num'
    else if (m[7]) kind = 'punc'
    else if (afterOn) kind = 'type'
    afterOn = kind === 'kw' && text === 'on'
    out.push({ kind, text })
    last = at + text.length
  }
  if (last < line.length) out.push({ kind: 'punc', text: line.slice(last) })
  return out
}
