/** What `FilePreview.vue` is given. It knows no store and no collection: the same component shows a file in the side pane and as a page. */

import type { AssetHost } from '../host.ts'
import type { Info, Kind } from '../model.ts'
import type { Transfer } from '../data/source.ts'
import type { Neighbour } from '../viewer/types.ts'

export interface PreviewProps {
  host: AssetHost
  name: string
  kind: Kind
  size: number
  /** Another content under the same name is another version: the preview opens it anew. */
  version: string
  /** The content, from the cache or downloaded with progress. */
  load: (t: Transfer) => Promise<Blob>
  /** The files a model names (its textures). */
  neighbour: Neighbour
  /** `side`: beside the list, narrow, only the controls one needs. `page`: all of it. */
  mode: 'side' | 'page'
  /** Its tab is in front. Nothing draws, plays or downloads by itself otherwise. */
  visible: boolean
}

export interface PreviewEvents {
  /** What opening it found out. */
  info: [info: Info]
}
