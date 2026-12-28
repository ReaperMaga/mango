/**
 * A zip as it is written, one file after another, without compressing: models, pictures and sounds are packed already. Sizes stand
 * before each file (all of it is there by then), and what is larger than a zip once could be gets the 64-bit fields.
 */

export interface ZipFile { path: string; at: number; blob: Blob }

const MAX32 = 0xffffffff
const MAX16 = 0xffff
/** Names are UTF-8. */
const UTF8 = 0x0800

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
/** Four bytes at a time. */
const TABLES = [TABLE, new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)].map(t => Uint32Array.from(t))
for (let n = 0; n < 256; n++) for (let k = 1; k < 4; k++) TABLES[k]![n] = TABLES[0]![TABLES[k - 1]![n]! & 0xff]! ^ (TABLES[k - 1]![n]! >>> 8)

export function crc32(bytes: Uint8Array, before = 0): number {
  const [t0, t1, t2, t3] = TABLES as [Uint32Array, Uint32Array, Uint32Array, Uint32Array]
  let c = ~before
  let i = 0
  for (const end = bytes.length - 3; i < end; i += 4) {
    c ^= bytes[i]! | bytes[i + 1]! << 8 | bytes[i + 2]! << 16 | bytes[i + 3]! << 24
    c = t3[c & 0xff]! ^ t2[c >>> 8 & 0xff]! ^ t1[c >>> 16 & 0xff]! ^ t0[c >>> 24]!
  }
  for (; i < bytes.length; i++) c = t0[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return ~c >>> 0
}

async function sumOf(blob: Blob): Promise<number> {
  let sum = 0
  const reader = blob.stream().getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return sum
    sum = crc32(value, sum)
  }
}

/** The date as DOS has it: the person's own time, in steps of two seconds, from 1980 on. */
function dosTime(at: number): [time: number, date: number] {
  const d = new Date(at)
  if (!(d.getFullYear() >= 1980 && d.getFullYear() < 2108)) return [0, 0x21]
  return [d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()]
}

/** Numbers in the order they are written, little endian: `[bytes, value]`. */
function fields(...of: [2 | 4 | 8, number][]): Uint8Array<ArrayBuffer> {
  const out = new DataView(new ArrayBuffer(of.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, value] of of) {
    if (size === 2) out.setUint16(at, value, true)
    else if (size === 4) out.setUint32(at, value, true)
    else out.setBigUint64(at, BigInt(value), true)
    at += size
  }
  return new Uint8Array(out.buffer)
}

/** `write` gets the parts in order and may take its time. Call `end` once after the last file. */
export function zipWriter(write: (part: Blob | Uint8Array<ArrayBuffer>) => Promise<void> | void) {
  const directory: Uint8Array<ArrayBuffer>[] = []
  let count = 0
  let offset = 0
  async function put(part: Blob | Uint8Array<ArrayBuffer>) {
    await write(part)
    offset += part instanceof Blob ? part.size : part.length
  }

  return {
    async add({ path, at, blob }: ZipFile) {
      const name = new TextEncoder().encode(path)
      const sum = await sumOf(blob)
      const { size } = blob
      const [time, date] = dosTime(at)
      const start = offset
      const large = size >= MAX32
      const far = start >= MAX32
      const needs = large || far ? 45 : 20
      const here = large ? fields([2, 1], [2, 16], [8, size], [8, size]) : fields()
      await put(fields([4, 0x04034b50], [2, large ? 45 : 20], [2, UTF8], [2, 0], [2, time], [2, date], [4, sum], [4, large ? MAX32 : size], [4, large ? MAX32 : size], [2, name.length], [2, here.length]))
      await put(name)
      if (here.length) await put(here)
      await put(blob)
      const more: [8, number][] = [...(large ? [[8, size], [8, size]] as [8, number][] : []), ...(far ? [[8, start]] as [8, number][] : [])]
      const extra = more.length ? fields([2, 1], [2, more.length * 8], ...more) : fields()
      directory.push(
        fields([4, 0x02014b50], [2, needs], [2, needs], [2, UTF8], [2, 0], [2, time], [2, date], [4, sum], [4, large ? MAX32 : size], [4, large ? MAX32 : size], [2, name.length], [2, extra.length], [2, 0], [2, 0], [2, 0], [4, 0], [4, far ? MAX32 : start]),
        name, extra,
      )
      count++
    },
    async end() {
      const start = offset
      for (const part of directory) await put(part)
      const size = offset - start
      const end = offset
      if (count >= MAX16 || start >= MAX32 || size >= MAX32) {
        await put(fields([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, size], [8, start]))
        await put(fields([4, 0x07064b50], [4, 0], [8, end], [4, 1]))
      }
      await put(fields([4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(count, MAX16)], [2, Math.min(count, MAX16)], [4, Math.min(size, MAX32)], [4, Math.min(start, MAX32)], [2, 0]))
    },
  }
}
