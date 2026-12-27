/** What the Asset Browser says. One object per language, so the dashboard shows the person's own. */

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export const en = {
  title: 'Assets',
  tooManyFiles: 'That is a lot of files',
  tooManyFilesBody: (n: number) => `Only the first ${n.toLocaleString()} are taken. Add the rest folder by folder.`,
  filesFailed: 'Could not read those files',
  addFiles: 'Add files',
  addFolder: 'Add a folder',
  saveTo: 'Save to',
  saveToProject: 'Save to this project…',
  saveToFolder: 'Save to a folder…',
  replace: 'Replace',
  replaceTitle: (name: string) => `Replace ${name}?`,
  replaceBody: (many: boolean) => (many ? 'A file with that name is there already. Your answer holds for every file that is there.' : 'A file with that name is there already.'),
  pickCollectionFolder: 'Use a folder as a collection',
  files: (n: number) => plural(n, 'file', 'files'),
}

export type Strings = typeof en
export const strings: Strings = { ...en }
