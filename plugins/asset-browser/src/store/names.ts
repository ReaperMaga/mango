/** Names as people order them and as every system takes them. */

import { words } from './words.ts'

/** Compares as text the way people sort: crate2 before crate10, no matter the case or accents. Made once per entry, as a collator is too slow for 50 000. */
export function sortKey(name: string): string {
  const plain = /^[\x20-\x7e]*$/.test(name) ? name.toLowerCase() : name.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
  // A number begins with how long it is: longer ones are larger.
  return plain.replace(/\d+/g, (digits) => {
    const n = digits.replace(/^0+(?=\d)/, '')
    return `0${String.fromCharCode(0x30 + Math.min(n.length, 0x40))}${n}`
  })
}

/** Why it cannot be a name (as the server has it, for every system), or null. */
export function nameProblem(name: string): string | null {
  if (!name.trim() || name === '.' || name === '..') return words.nameEmpty
  if ([...name].length > 200) return words.nameLong
  // eslint-disable-next-line no-control-regex
  if (/[/\\:*?"<>|\u0000-\u001f\u007f]/.test(name)) return words.nameChars
  return /[. ]$/.test(name) ? words.nameEnd : null
}
