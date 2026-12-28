/** The members of a tar archive as they come by: ustar, GNU's long names, pax headers. What it says about itself is checked. */

import { damaged, type Gunzip } from './gunzip.ts'

const BLOCK = 512
/** A long name or a pax header; a real one is far below. */
const MOST_HEADER = 1024 * 1024

export interface Member {
  /** Which one it is, from 0. */
  index: number
  name: string
  size: number
  /** `other`: a link, a device. It has no content of its own. */
  type: 'file' | 'folder' | 'other'
}

const decoder = new TextDecoder()

function text(bytes: Uint8Array): string {
  const end = bytes.indexOf(0)
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end))
}

function number(field: Uint8Array): number {
  let n = 0
  if (field[0]! & 0x80) {
    // GNU's way for what is too large for the octal digits.
    n = field[0]! & 0x3f
    for (const b of field.subarray(1)) n = n * 256 + b
  } else {
    const digits = text(field).trim()
    if (digits && !/^[0-7]+$/.test(digits)) throw damaged()
    n = digits ? parseInt(digits, 8) : 0
  }
  if (!Number.isSafeInteger(n)) throw damaged()
  return n
}

/** `27 path=some/where\n`, one after another; the number counts the whole record. */
function paxOf(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>()
  for (let at = 0; at < bytes.length && bytes[at];) {
    const space = bytes.indexOf(0x20, at)
    const length = space < 0 ? NaN : Number(decoder.decode(bytes.subarray(at, space)))
    if (!Number.isInteger(length) || length <= space - at || at + length > bytes.length) throw damaged()
    const record = decoder.decode(bytes.subarray(space + 1, at + length - 1))
    const equals = record.indexOf('=')
    if (equals > 0) out.set(record.slice(0, equals), record.slice(equals + 1))
    at += length
  }
  return out
}

export class Tar {
  private readonly from: Gunzip
  private index = -1
  /** Of the member that is current: its content, and what fills its last block. */
  private left = 0
  private padding = 0

  constructor(from: Gunzip) { this.from = from }

  /** Which member is current; -1 before the first. */
  get current() { return this.index }

  /** The next member; what was not read of the one before is passed over. Null at the end, which is right to the last byte then. */
  async next(): Promise<Member | null> {
    let name: string | null = null
    let size: number | null = null
    for (;;) {
      await this.from.skip(this.left + this.padding)
      this.left = this.padding = 0
      const head = await this.from.take(BLOCK)
      if (!head) return null
      if (head.every(b => b === 0)) {
        await this.from.finish()
        return null
      }
      // The sum counts its own field as spaces.
      let sum = 8 * 0x20
      for (let i = 0; i < BLOCK; i++) if (i < 148 || i >= 156) sum += head[i]!
      if (sum !== number(head.subarray(148, 156))) throw damaged()

      const type = String.fromCharCode(head[156]!)
      this.sized(number(head.subarray(124, 136)))
      if (type === 'L' || type === 'x') {
        if (this.left > MOST_HEADER) throw damaged()
        const said = await this.rest()
        if (type === 'L') name = text(said)
        else {
          const pax = paxOf(said)
          name = pax.get('path') ?? name
          if (pax.has('size')) size = Number(pax.get('size'))
        }
        continue
      }
      // A long name of a link, and what holds for all members: neither says anything we want.
      if (type === 'K' || type === 'g') continue

      if (size !== null) {
        if (!Number.isSafeInteger(size) || size < 0) throw damaged()
        this.sized(size)
      }
      if (name === null) {
        name = text(head.subarray(0, 100))
        // GNU keeps other things in that field.
        const prefix = text(head.subarray(257, 263)) === 'ustar' ? text(head.subarray(345, 500)) : ''
        if (prefix && head[262] === 0) name = `${prefix}/${name}`
      }
      const folder = type === '5' || (/^[0\0]$/.test(type) && name.endsWith('/'))
      return { index: ++this.index, name, size: this.left, type: folder ? 'folder' : /^[07\0]$/.test(type) ? 'file' : 'other' }
    }
  }

  private sized(size: number) {
    this.left = size
    this.padding = (BLOCK - size % BLOCK) % BLOCK
  }

  /** What is left of the current member; only for what is known to be small. */
  async rest(): Promise<Uint8Array<ArrayBuffer>> { return this.take(this.left) }

  /** The next bytes of the current member; fewer at its end. */
  async take(length: number): Promise<Uint8Array<ArrayBuffer>> {
    const wanted = Math.min(length, this.left)
    const out = wanted ? await this.from.take(wanted) : new Uint8Array(0)
    if (!out) throw damaged()
    this.left -= wanted
    return out
  }

  async skip(length: number): Promise<void> {
    const some = Math.min(length, this.left)
    await this.from.skip(some)
    this.left -= some
  }

  close() { this.from.close() }
}
