import { cleanRel } from '@/remote/git'

/**
 * What the Files screens know without drawing anything: paths inside a project, the order and the search of a folder,
 * an edit and when it may be left, and what a failed read or save was about. Plain TypeScript, tested in Node.
 * Names come from a real folder: they may hold spaces, `%`, `\` or a line break, and only `/` parts them.
 */

export interface Entry { name: string; folder: boolean }

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)
export const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/**
 * A path as a route's parameter. The router decodes `%` escapes in what it is given, more than once on some ways, so a
 * file called `100%25.txt` would come out as another one: nothing it reads as an escape is left in.
 */
export const toParam = (path: string) => path.replace(/[~%+]/g, c => ({ '~': '~0', '%': '~1', '+': '~2' })[c]!)
export const fromParam = (param: string) => param.replace(/~([012])/g, (_, n: string) => '~%+'[Number(n)]!)

/** The path a route names, or null for one that is not inside the project. */
export function pathOf(param: string | undefined): string | null {
  if (!param) return ''
  try { return cleanRel(fromParam(param)) } catch { return null }
}

export type FileKind = 'text' | 'picture' | 'audio' | 'video'

/** How a file opens, by its name. What it really holds is checked when it is read. */
export function kindOf(name: string): FileKind {
  const ext = extensionOf(name)
  if (/^(png|jpe?g|gif|webp|avif|bmp)$/.test(ext)) return 'picture'
  if (/^(mp3|wav|m4a)$/.test(ext)) return 'audio'
  return /^(mp4|mov|webm)$/.test(ext) ? 'video' : 'text'
}
/** Without its dot, in lower case; empty for `Makefile` and `.env`. */
export function extensionOf(path: string): string {
  const name = lastPart(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}
export const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name)
/** `.env`, `.env.local`: values that should not end up anywhere else. */
export const isSecret = (path: string) => /^\.env(\.|$)/i.test(lastPart(path))

/** Folders first, then by name whatever its case, as the desktop's tree. */
export function sorted(entries: readonly Entry[]): Entry[] {
  const key = new Map(entries.map(e => [e, e.name.toLowerCase()]))
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return [...entries].sort((a, b) =>
    Number(b.folder) - Number(a.folder) || order(key.get(a)!, key.get(b)!) || order(a.name, b.name))
}

export function matching(entries: readonly Entry[], query: string): Entry[] {
  const q = query.trim().toLowerCase()
  return q ? entries.filter(e => e.name.toLowerCase().includes(q)) : [...entries]
}

/* ---------- an edit ---------- */

/** A text file as it was read (`saved`, with its `version`) and as it stands in the editor. */
export interface Edit { saved: string; version: string; draft: string }

export const opened = (content: string, version: string): Edit => ({ saved: content, version, draft: content })
export const isDirty = (e: Edit | null): boolean => !!e && e.draft !== e.saved
/** After a save: what was sent is what the file holds now. What was typed meanwhile stays, and stays unsaved. */
export const savedAs = (e: Edit, sent: string, version: string): Edit => ({ saved: sent, version, draft: e.draft })

/** Only the newest of several requests may answer: `const mine = latest.next()`, and later `mine()` says whether it still is. */
export function createLatest() {
  let last = 0
  return {
    next() {
      const id = ++last
      return () => id === last
    },
    /** Nothing asked for so far may answer any more. */
    drop() { last++ },
  }
}

/* ---------- what went wrong ---------- */

export type Problem = 'changed' | 'tooLarge' | 'notText' | 'notMedia' | 'readOnly' | 'gone' | 'denied' | 'other'

const PROBLEMS: [RegExp, Problem][] = [
  [/file changed on disk/i, 'changed'],
  [/choose (a text file|media) up to|exceeds the text limit|pictures up to/i, 'tooLarge'],
  [/unsupported media file|is not a png, jpeg/i, 'notMedia'],
  [/unsupported file|not utf-8 text/i, 'notText'],
  [/read-only or shared/i, 'readOnly'],
  [/no such file or directory|does not exist in the environment/i, 'gone'],
  [/permission denied/i, 'denied'],
]

/** What a failed read or save was about, and its reason in one line: a script that broke off says it last. */
export function problemOf(message: string): { kind: Problem; reason: string } {
  const reason = message.trim().split('\n').at(-1)!.trim()
  return { kind: PROBLEMS.find(([re]) => re.test(reason))?.[1] ?? 'other', reason }
}
