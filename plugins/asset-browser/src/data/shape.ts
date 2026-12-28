/** Reading what a server or the backend answered, which another version of either may have written. */

import type { Info } from '../model.ts'
import { words } from '../store/words.ts'
import { SourceError } from './source.ts'

export type Json = Record<string, unknown>
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
export const text = (v: unknown) => (typeof v === 'string' ? v : '')
export const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
export const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : [])

const NUMBERS = ['width', 'height', 'duration', 'sampleRate', 'channels', 'triangles', 'vertices', 'meshes', 'materials', 'bones', 'clips', 'files', 'textures'] as const

/** Of what a file lacks, enough to notice when it comes. */
export const MAX_LACKS = 12

/** Only what we know, and only as the type it has: any client may have written it. */
export function infoOf(v: unknown): Info | null {
  if (!isObject(v)) return null
  const info: Info = {}
  for (const key of NUMBERS) {
    const n = v[key]
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) info[key] = n
  }
  const e = v.extent
  if (Array.isArray(e) && e.length === 3 && e.every(x => typeof x === 'number' && Number.isFinite(x))) info.extent = [e[0], e[1], e[2]] as [number, number, number]
  if (typeof v.failed === 'string' && v.failed) info.failed = v.failed.slice(0, 200)
  if (Array.isArray(v.lacks)) {
    const lacks = v.lacks.filter(id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)).slice(0, MAX_LACKS) as string[]
    if (lacks.length) info.lacks = lacks
  }
  return info
}

/** `{ guid: [id of an entry] }` */
export const guidsOf = (v: unknown): Map<string, string[]> =>
  new Map(Object.entries(isObject(v) ? v : {}).map(([guid, ids]) => [guid, Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []]))

/** The pictures of a binary answer: for each, the length of a JSON header (4 bytes, big endian), the header, its bytes. */
export function unpackThumbs(answer: ArrayBuffer): { id: string; version: string; blob: Blob }[] {
  const out: { id: string; version: string; blob: Blob }[] = []
  const view = new DataView(answer)
  const decoder = new TextDecoder()
  try {
    for (let at = 0; at < answer.byteLength;) {
      const length = view.getUint32(at)
      const head: unknown = JSON.parse(decoder.decode(new Uint8Array(answer, at + 4, length)))
      at += 4 + length
      if (!isObject(head) || typeof head.size !== 'number' || !(head.size >= 0) || at + head.size > answer.byteLength) throw new RangeError()
      // Only pictures: the type goes into an object URL.
      const type = /^image\/(png|jpeg|webp)$/.test(text(head.type)) ? text(head.type) : 'image/png'
      out.push({ id: text(head.id), version: String(head.version ?? ''), blob: new Blob([new Uint8Array(answer, at, head.size)], { type }) })
      at += head.size
    }
  } catch {
    throw new SourceError('unknown', words.strange)
  }
  return out
}

export async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  // A call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(binary)
}

export const cancelled = () => new SourceError('cancelled', words.cancelled)
export function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw cancelled()
}

/** A wait that ends early, rejecting, when `signal` does. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(cancelled())
    const stop = () => { clearTimeout(timer); fail(cancelled()) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); done() }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}
