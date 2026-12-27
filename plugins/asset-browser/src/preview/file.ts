import type { Info, Kind } from '../model.ts'
import type { Neighbour } from '../viewer/types.ts'

/** A file with its content, as `FilePreview.vue` hands it to the preview of its kind. Every try is a new object. */
export interface PreviewFile {
  name: string
  kind: Kind
  size: number
  blob: Blob
  neighbour: Neighbour
  /** Aborted once another file is wanted: nothing of this one may show after that. */
  signal: AbortSignal
}

export interface KindProps {
  file: PreviewFile
  mode: 'side' | 'page'
  /** In front, and not covered by a note: only then it draws and plays. */
  active: boolean
}

export interface KindEvents {
  /** The file shows. `info`: what is known of it; null when there is nothing, or not yet: then it is told again. */
  ready: [file: PreviewFile, info: Info | null]
  /** `broken`: the file itself is at fault, not the viewer or this browser. */
  failed: [file: PreviewFile, message: string, broken: boolean]
}
