/** What importing a Unity package says. One object per language. */

import { unity as de } from '../i18n/de.ts'
import { counted, spoken } from '../i18n/language.ts'
import { unity as ru } from '../i18n/ru.ts'

const plural = counted.en
const files = (n: number) => plural(n, 'file', 'files')

export const en = {
  // Reading one
  notPackage: 'This is not a Unity package, although its name says so.',
  damaged: 'This package is damaged or incomplete, so nothing can be imported from it. Download or export it again.',
  changed: 'The package changed while it was read. Try again.',
  tooLarge: 'This package unpacks to far more than its size suggests. It is not opened, as it could fill the disk.',
  tooMany: 'This package has more than 50,000 files, which is more than a collection takes.',
  noUnpacking: 'This browser cannot unpack files. Use a newer version of it.',

  // Files being added have packages among them
  askTitle: (n: number, name: string) => (n === 1 ? `Import the files in ${name}?` : `Import the files in ${n.toLocaleString()} Unity packages?`),
  askBody: 'Imported, its models, textures and other files are ordinary files here: you can look at them, search them and share them.',
  askRest: (n: number) => (n === 1 ? 'The other file is added either way.' : `The other ${n.toLocaleString()} files are added either way.`),
  keep: (n: number): string => (n === 1 ? 'Keep the package as one file' : 'Keep the packages as files'),
  importThem: (n: number): string => (n === 1 ? 'Import its files' : 'Import their files'),

  // Choosing what is imported
  title: (name: string) => `Import ${name}`,
  reading: 'Reading the package',
  readSoFar: (done: string, total: string) => `Reading the package, ${done} of ${total}`,
  opening: 'Opening the package…',
  retry: 'Try again',
  close: 'Close',
  cancel: 'Cancel',
  find: 'Find in the package',
  nothingFound: 'Nothing in the package has that name',
  list: (name: string) => `Files in ${name}`,
  goesTo: 'Goes to',
  all: 'Select all',
  chosen: (n: number, of: number, size: string) => (n ? `${n === of ? files(n) : `${n.toLocaleString()} of ${files(of)}`}, ${size}` : 'Nothing selected'),
  was: (name: string) => `was ${name}`,
  changedNames: (n: number) => (n === 1 ? '1 name is changed, so that it works on every system.' : `${n.toLocaleString()} names are changed, so that they work on every system.`),
  empty: 'There are no files in this package.',
  importFiles: (n: number) => (n ? `Import ${files(n)}` : 'Import'),
  failed: 'Could not import the files',

  // The preview, and what leads here
  importFrom: 'Import files…',
  files,
  unpacked: (size: string) => `${size} unpacked`,
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
