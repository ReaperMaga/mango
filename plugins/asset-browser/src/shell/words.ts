/** What a file is, in the few words that fit under its name. */

import { formatTag } from '../i18n/language.ts'
import { extension, formatSize, formatTime, shortCount } from '../ui/format.ts'
import type { Entry, Info, Kind } from '../model.ts'
import { strings } from '../strings.ts'

export const KIND_ICON: Record<Kind, string> = { model: 'box', material: 'palette', image: 'image', audio: 'audio-lines', video: 'film', text: 'file-text', package: 'package', other: 'file' }
export const KINDS = Object.keys(KIND_ICON) as Kind[]
/** Shown in 3D: its picture stands on the same ground as the view it opens in. */
export const onGround = (kind: Kind) => kind === 'model' || kind === 'material'

/** `GLB · 12.4k tris`, `MAT · 3 textures`, `PNG · 2048 × 2048`, `WAV · 0:03`, `UNITYPACKAGE · 214 files`, else its size, unless that stands beside it (`sized`). */
export function detailOf(entry: Entry, info: Info | null = entry.info, sized = false): string {
  const format = extension(entry.name).toUpperCase()
  const fact = info?.triangles !== undefined ? strings.triangles(shortCount(info.triangles))
    : info?.textures ? strings.textures(info.textures)
      : info?.duration !== undefined ? formatTime(info.duration)
        : info?.files !== undefined ? strings.files(info.files)
          : info?.width && info.height ? `${info.width} × ${info.height}`
            : sized ? '' : formatSize(entry.size)
  return [format, fact].filter(Boolean).join(' · ')
}

/* Made once for each language: `toLocaleDateString` makes one for every call. */
const made = new Map<string, Intl.DateTimeFormat>()
function format(sameYear: boolean): Intl.DateTimeFormat {
  const tag = formatTag()
  const key = `${tag} ${sameYear}`
  let of = made.get(key)
  if (!of) made.set(key, of = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', ...(sameYear ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) }))
  return of
}
export function dateOf(at: number): string {
  if (!at) return ''
  const d = new Date(at)
  return format(d.getFullYear() === new Date().getFullYear()).format(d)
}
