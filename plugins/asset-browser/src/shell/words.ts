/** What a file is, in the few words that fit under its name. */

import { extension, formatSize, formatTime, shortCount } from '../ui/format.ts'
import type { Entry, Info, Kind } from '../model.ts'
import { strings } from '../strings.ts'

export const KIND_ICON: Record<Kind, string> = { model: 'box', image: 'image', audio: 'audio-lines', video: 'film', text: 'file-text', package: 'package', other: 'file' }
export const KINDS = Object.keys(KIND_ICON) as Kind[]

/** `GLB · 12.4k tris`, `PNG · 2048 × 2048`, `WAV · 0:03`, `UNITYPACKAGE · 214 files`, else its size, unless that stands beside it (`sized`). */
export function detailOf(entry: Entry, info: Info | null = entry.info, sized = false): string {
  const format = extension(entry.name).toUpperCase()
  const fact = info?.triangles !== undefined ? strings.triangles(shortCount(info.triangles))
    : info?.duration !== undefined ? formatTime(info.duration)
      : info?.files !== undefined ? strings.files(info.files)
        : info?.width && info.height ? `${info.width} × ${info.height}`
          : sized ? '' : formatSize(entry.size)
  return [format, fact].filter(Boolean).join(' · ')
}

/* Made once: `toLocaleDateString` makes one for every call. */
let sameYear: Intl.DateTimeFormat | undefined
let otherYear: Intl.DateTimeFormat | undefined
export function dateOf(at: number): string {
  if (!at) return ''
  const d = new Date(at)
  return d.getFullYear() === new Date().getFullYear()
    ? (sameYear ??= new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).format(d)
    : (otherYear ??= new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })).format(d)
}
