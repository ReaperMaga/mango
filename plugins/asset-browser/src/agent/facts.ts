/** Collections and files in the words agents read: one line each, English only. */

import { canEdit, type Collection, type Entry, type Info, type Kind } from '../model.ts'
import { kindOf } from '../store/kinds.ts'

/** What agents call the kinds. */
export const KINDS: Record<string, Kind> = { model: 'model', material: 'material', picture: 'image', sound: 'audio', video: 'video', text: 'text', package: 'package', other: 'other' }
const KIND_WORD = Object.fromEntries(Object.entries(KINDS).map(([word, kind]) => [kind, word])) as Record<Kind, string>

/** Names are other people's: none may look like a line of its own. */
export const plain = (text: string, max = 300) => {
  const line = text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()
  return line.length > max ? `${line.slice(0, max)}…` : line
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

export function bytes(n: number): string {
  if (n < 1000) return `${n} B`
  const units = ['kB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1000; i++ } while (n >= 999.5 && i < units.length - 1)
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

const short = (n: number) => String(Number(n.toPrecision(3)))

export function infoFacts(info: Info | null): string[] {
  if (!info) return []
  const out: string[] = []
  if (info.width && info.height) out.push(`${info.width} x ${info.height} px`)
  if (info.duration !== undefined) out.push(`${short(info.duration)} s`)
  if (info.sampleRate) out.push(`${short(info.sampleRate / 1000)} kHz`)
  if (info.channels) out.push(info.channels === 1 ? 'mono' : info.channels === 2 ? 'stereo' : `${info.channels} channels`)
  if (info.triangles) out.push(count(info.triangles, 'triangle'))
  if (info.extent) out.push(`${info.extent.map(short).join(' x ')} units (x, y, z)`)
  if (info.materials) out.push(count(info.materials, 'material'))
  if (info.textures) out.push(count(info.textures, 'texture'))
  if (info.bones) out.push(count(info.bones, 'bone'))
  if (info.clips) out.push(count(info.clips, 'animation'))
  if (info.failed) out.push(`could not be opened: ${plain(info.failed, 200)}`)
  return out
}

/** `ref` is how the other tools name it, and says where it is. */
export function entryLine(ref: string, entry: Entry, files?: number): string {
  if (entry.kind === 'folder') return `${ref}/ | folder${files === undefined ? '' : ` | ${count(files, 'file')}`}`
  return [ref, KIND_WORD[kindOf(entry.name)], bytes(entry.size), infoFacts(entry.info).join(', ')].filter(Boolean).join(' | ')
}

export function collectionLine(handle: string, c: Collection): string {
  const size = c.missing ? 'its folder is not there now' : c.files === null ? 'not counted' : `${count(c.files, 'file')}, ${bytes(c.bytes ?? 0)}`
  const may = c.place === 'local' ? "a folder on the person's computer" : `on Mango Cloud, the person may ${canEdit(c) ? 'look and change it' : 'only look'}`
  return [handle, `"${plain(c.name, 200)}"`, size, may, plain(c.description, 200)].filter(Boolean).join(' | ')
}

/** What a sound is like, from the loudest of each of its parts. */
export function soundFacts(peaks: ArrayLike<number>, duration: number | undefined): string[] {
  let top = 0
  for (let i = 0; i < peaks.length; i++) top = Math.max(top, peaks[i]!)
  if (top < 0.001) return ['silent']
  const out = [`peak ${top >= 0.9995 ? '0' : (20 * Math.log10(top)).toFixed(1)} dBFS`]
  if (!duration) return out
  // 40 dB below its loudest is nothing to hear beside it.
  const heard = (i: number) => peaks[i]! > top / 100
  let from = 0
  let to = peaks.length - 1
  while (!heard(from)) from++
  while (!heard(to)) to--
  const at = (i: number) => (i / peaks.length) * duration
  if (at(from) > 0.05) out.push(`starts after ${short(at(from))} s of silence`)
  if (duration - at(to + 1) > 0.05) out.push(`silent from ${short(at(to + 1))} s on`)
  return out
}
