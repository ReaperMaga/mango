/** What the stores and sources say to people. */

import { words as de } from '../i18n/de.ts'
import { counted, spoken } from '../i18n/language.ts'
import { words as ru } from '../i18n/ru.ts'

const n = counted.en

const en = {
  connecting: 'Connecting to Mango Cloud…',
  unreachable: 'Mango Cloud cannot be reached.',
  slow: 'Mango Cloud did not answer in time.',
  lost: 'The connection to Mango Cloud was lost.',
  answered: (status: number) => `Mango Cloud answered ${status}.`,
  strange: 'Mango Cloud answered something this version of the Asset Browser does not read.',
  protocol: (theirs: number) => `This Mango Cloud speaks version ${theirs} of the asset protocol. Update the older of the two.`,
  tooOld: 'This Mango Cloud is too old for assets. Update it to 0.67 or newer.',
  mangoTooOld: 'This version of Mango is too old for assets on a Mango Cloud. Update Mango to 0.67 or newer.',
  tooLarge: 'The file is larger than this Mango Cloud takes.',
  shrunk: 'The file changed while it was read. Try again.',
  cancelled: 'Cancelled.',

  cloudOnly: 'Only collections on a Mango Cloud can do that.',
  gone: 'It is no longer there.',
  noPlace: 'This collection cannot be reached now.',
  taken: (name: string) => `There is already something called ${name} here.`,
  intoItself: 'A folder cannot go into itself.',
  nameEmpty: 'Type a name.',
  nameLong: 'A name has at most 200 characters.',
  nameChars: 'A name cannot have / \\ : * ? " < > or | in it.',
  nameEnd: 'A name cannot end with a dot or a space.',

  loadFailed: 'Could not open the collection',
  renameFailed: (name: string) => `Could not rename ${name}`,
  moveFailed: (count: number) => `Could not move ${n(count, 'item', 'items')}`,
  deleteFailed: (count: number) => `Could not delete ${n(count, 'item', 'items')}`,
  restoreFailed: 'Could not bring it back',
  folderFailed: 'Could not make the folder',
  deleted: (count: number, name: string) => (count === 1 ? `${name} deleted` : `${n(count, 'item', 'items')} deleted`),
  trashed: (count: number, name: string) => (count === 1 ? `${name} moved to the trash` : `${n(count, 'item', 'items')} moved to the trash`),
  undo: 'Undo',
  apart: (name: string, why: string) => `${why} ${name} and its .meta file may have different names now: look at both, as Unity needs them to match.`,
  metaRestore: (name: string) => `Could not bring back the .meta file of ${name}`,
  metaFailed: (why: string) => `The file was added, but not its .meta: ${why}`,

  lookSlow: 'It took too long to open.',
  lookFailed: 'It could not be opened.',
}

export type Words = typeof en
export const words = spoken<Words>({ en, de, ru })
