/** Paths as a package has them, made into ones every system takes and that lead nowhere else. */

import { META } from '../store/companions.ts'

/** With room for a number and for its `.meta`. */
const LONGEST = 200 - ' (1000)'.length - META.length
/** A server takes 32 folders below each other, and the import goes into one that is there. */
const DEEPEST = 24
/** What Windows keeps for devices, with any extension. */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?=$|\.)/i

/** Control characters, those that turn text around, and what a path or a system has another use for. */
// eslint-disable-next-line no-control-regex
const BAD = /[\\:*?"<>|\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g

// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g
/** What a package calls it, only to be read: nothing in it moves or hides the text around it. */
export const legible = (name: string) => name.slice(0, 300).replace(UNSEEN, '\ufffd')

function safeName(name: string): string {
  let out = name.normalize('NFC').replace(BAD, '-').replace(/[. ]+$/, '').trimStart()
  if (!out) return '-'
  // Hidden files are not part of a collection.
  if (out.startsWith('.')) out = `_${out}`
  out = out.replace(DEVICE, '$1-')
  const letters = [...out]
  if (letters.length <= LONGEST) return out
  const dot = letters.lastIndexOf('.')
  const end = dot > 0 && letters.length - dot <= 20 ? letters.slice(dot) : []
  return [...letters.slice(0, LONGEST - end.length), ...end].join('').replace(/[. ]+$/, '')
}

/** `Assets/Props/crate.fbx` as `Props/crate.fbx`; empty for the `Assets` folder itself. `changed`: its names could not stay as they were. */
export function safePath(path: string): { path: string; changed: boolean } {
  const parts = path.replaceAll('\\', '/').split('/').filter(p => p && p !== '.')
  const clean = parts.filter((p, i) => p !== '..' && !(i === 0 && /^[a-z]:$/i.test(p)))
  let changed = clean.length !== parts.length || /^\s*\//.test(path)
  if (clean[0]?.toLowerCase() === 'assets') clean.shift()
  if (clean.length > DEEPEST) {
    clean.splice(DEEPEST - 1, clean.length - DEEPEST)
    changed = true
  }
  const names = clean.map(safeName)
  return { path: names.join('/'), changed: changed || names.some((n, i) => n !== clean[i]!.normalize('NFC')) }
}
