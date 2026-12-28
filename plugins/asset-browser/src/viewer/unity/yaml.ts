/**
 * Unity's own files as text: materials, prefabs, `.meta`. They are a small part of YAML, written by one program, so this reads that
 * part and nothing more. Numbers stay text: ids have 64 bits. Pure.
 */
import { damaged, ViewerError } from '../formats.ts'

export type Yaml = string | Yaml[] | YamlMap
/** Without a prototype: a key may be called anything. */
export interface YamlMap { [key: string]: Yaml }

const DEEP = 60
const KEY = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'{[\-#][^:]*?|-[^\s:][^:]*?)):(?: +(.*)|)$/
const map = (): YamlMap => Object.create(null) as YamlMap

/** What Unity writes when a project's assets are not kept as text. */
const BINARY = "This file is saved in Unity's binary form. With Asset Serialization set to Force Text in the project's settings, Unity writes it so that it can be shown."

export interface UnityDoc {
  /** Unity's number for its class: 1 is a GameObject, 21 a material. */
  readonly cls: number
  readonly id: string
  /** Only stands for something that is in another prefab. */
  readonly stripped: boolean
  /** What it holds, read when first asked for. */
  readonly data: YamlMap
}

/** The objects in a file. */
export function unityDocs(bytes: ArrayBuffer | Uint8Array): UnityDoc[] {
  const all = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (all.subarray(0, 64).includes(0)) throw new ViewerError(BINARY)
  const text = new TextDecoder().decode(all)
  const heads = [...text.matchAll(/^--- !u!(\d+) &(-?\d+)( stripped)?.*$/gm)]
  if (!heads.length) throw new ViewerError("This is not one of Unity's files.")
  return heads.map((head, i) => {
    let data: YamlMap | null = null
    return {
      cls: Number(head[1]),
      id: head[2]!,
      stripped: !!head[3],
      get data() {
        if (data) return data
        const whole = readYaml(text.slice(head.index + head[0].length, heads[i + 1]?.index))
        // `GameObject:` and everything below it.
        return data = asMap(Object.values(whole)[0])
      },
    }
  })
}

export function readYaml(text: string): YamlMap {
  return asMap(new Reader(text.split(/\r?\n/)).block(0, 0))
}

class Reader {
  private at = 0
  private readonly lines: string[]
  constructor(lines: string[]) { this.lines = lines }

  /** The next line that says something; its indentation, or -1 at the end. */
  private next(): number {
    for (; this.at < this.lines.length; this.at++) {
      const line = this.lines[this.at]!
      const indent = line.search(/\S/)
      if (indent < 0 || line[indent] === '#' || (!indent && /^(%|---|\.\.\.)/.test(line))) continue
      return indent
    }
    return -1
  }

  block(least: number, deep: number): Yaml {
    if (deep > DEEP) throw damaged()
    const indent = this.next()
    if (indent < least) return ''
    const first = this.lines[this.at]!.slice(indent)
    if (/^-( |$)/.test(first)) return this.list(indent, deep)
    return KEY.test(first) ? this.map(indent, deep) : this.scalar(first, indent - 1)
  }

  private list(indent: number, deep: number): Yaml[] {
    const out: Yaml[] = []
    while (this.next() === indent) {
      const line = this.lines[this.at]!
      if (!/^-( |$)/.test(line.slice(indent))) break
      // What follows the dash is a block of its own, further in.
      this.lines[this.at] = `${' '.repeat(indent + 2)}${line.slice(indent + 2)}`
      if (line.slice(indent + 2).trim()) out.push(this.block(indent + 1, deep + 1))
      else {
        this.at++
        out.push(this.next() > indent ? this.block(indent + 1, deep + 1) : '')
      }
    }
    return out
  }

  private map(indent: number, deep: number): YamlMap {
    const out = map()
    while (this.next() === indent) {
      const found = KEY.exec(this.lines[this.at]!.slice(indent))
      if (!found) break
      const key = plain(found[1]!)
      let value: Yaml
      if (found[2]?.trim()) value = this.scalar(found[2], indent)
      else {
        this.at++
        const below = this.next()
        // A list may stand as far out as the key it belongs to.
        const list = below === indent && /^-( |$)/.test(this.lines[this.at]!.slice(indent))
        value = below > indent || list ? this.block(indent, deep + 1) : ''
      }
      // Before 5.5 lists were written as one `data:` after another.
      if (key === 'data' && key in out) {
        const before = out[key]!
        if (Array.isArray(before)) before.push(value)
        else out[key] = [before, value]
      } else out[key] = value
    }
    return out
  }

  /** A value that begins on this line. It goes on below for as long as lines are further in than `indent`. */
  private scalar(start: string, indent: number): Yaml {
    this.at++
    const kind = start[0]!
    const parts = [start.trim()]
    const more = () => {
      const line = this.lines[this.at]
      if (line === undefined || (line.trim() && line.search(/\S/) <= indent)) return false
      this.at++
      parts.push(line.trim())
      return true
    }
    if (kind === '{' || kind === '[') {
      while (!whole(parts.join(' ')) && more()) { /* until it is closed */ }
      return new Flow(parts.join(' ')).value(0)
    }
    if (kind === '"' || kind === "'") {
      const closed = kind === '"' ? /^"(?:[^"\\]|\\[^])*"\s*$/ : /^'(?:[^']|'')*'\s*$/
      while (!closed.test(folded(parts)) && more()) { /* until it is closed */ }
      return plain(folded(parts))
    }
    while (more()) { /* long names are wrapped */ }
    return folded(parts).trimEnd()
  }
}

/** Lines of one text: a break is a space, an empty line is a break. */
function folded(parts: string[]): string {
  if (parts.length === 1) return parts[0]!
  let out = parts[0]!
  let empty = 0
  for (const part of parts.slice(1)) {
    if (!part) { empty++; continue }
    if (empty) out += '\n'.repeat(empty) + part
    else out = /(^|[^\\])(\\\\)*\\$/.test(out) ? out.slice(0, -1) + part.replace(/^\\(?= )/, '') : `${out} ${part}`
    empty = 0
  }
  return out
}

function whole(text: string): boolean {
  let open = 0
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) open += token === '{' || token === '[' ? 1 : token === '}' || token === ']' ? -1 : 0
  return open <= 0
}

/** `{fileID: 0, guid: …, type: 3}` */
class Flow {
  private at = 0
  private readonly text: string
  constructor(text: string) { this.text = text }

  value(deep: number): Yaml {
    if (deep > DEEP) throw damaged()
    this.skip()
    const c = this.text[this.at]
    if (c === '[') {
      const out: Yaml[] = []
      for (this.at++; this.more(']');) out.push(this.value(deep + 1))
      return out
    }
    if (c === '{') {
      const out = map()
      for (this.at++; this.more('}');) {
        const key = this.token(true)
        this.skip()
        if (this.text[this.at] === ':') {
          this.at++
          out[key] = this.value(deep + 1)
        } else out[key] = ''
      }
      return out
    }
    return this.token(false)
  }

  private skip() { while (/\s/.test(this.text[this.at] ?? '')) this.at++ }

  /** Whether there is another one before `end`, which is passed otherwise. */
  private more(end: string): boolean {
    this.skip()
    if (this.text[this.at] === ',') this.at++
    this.skip()
    if (this.at < this.text.length && this.text[this.at] !== end) return true
    this.at++
    return false
  }

  private token(key: boolean): string {
    this.skip()
    const rest = key ? /("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:,}\]]*)/y : /("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,}\]]*)/y
    rest.lastIndex = this.at
    const found = rest.exec(this.text)?.[0] ?? ''
    // Something stands where nothing may: passed, so that this ends.
    this.at += Math.max(1, found.length)
    return plain(found.trim())
  }
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v', _: '\xa0' }
function plain(text: string): string {
  if (text.length > 1 && text[0] === "'" && text.at(-1) === "'") return text.slice(1, -1).replaceAll("''", "'")
  if (text.length < 2 || text[0] !== '"' || text.at(-1) !== '"') return text
  return text.slice(1, -1).replace(/\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|U([0-9a-f]{8})|(.))/gi, (_, x?: string, u?: string, long?: string, one?: string) => {
    const code = x ?? u ?? long
    if (code !== undefined) return Number.parseInt(code, 16) <= 0x10FFFF ? String.fromCodePoint(Number.parseInt(code, 16)) : ''
    return ESCAPES[one!] ?? one!
  })
}

/* ---- looking into it */

const NONE = Object.freeze(map())
export const asMap = (v: Yaml | undefined): YamlMap => (v === undefined || typeof v === 'string' || Array.isArray(v) ? NONE : v)
export const asList = (v: Yaml | undefined): Yaml[] => (Array.isArray(v) ? v : [])
export const asText = (v: Yaml | undefined): string => (typeof v === 'string' ? v : '')
export function asNumber(v: Yaml | undefined, or = 0): number {
  const n = typeof v === 'string' && v ? Number(v) : NaN
  return Number.isFinite(n) ? n : or
}

/** Something in this file, or in the one whose `.meta` has this id. */
export interface Ref { readonly id: string; readonly guid: string | null }

export const GUID = /^[0-9a-f]{32}$/
export function asRef(v: Yaml | undefined): Ref | null {
  const { fileID, guid } = asMap(v)
  const id = asText(fileID)
  if (!/^-?\d+$/.test(id) || id === '0') return null
  const file = asText(guid).toLowerCase()
  return { id, guid: GUID.test(file) && !/^0+$/.test(file) ? file : null }
}
