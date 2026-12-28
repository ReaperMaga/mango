/** What `FilePreview.vue` is given. It knows no store and no collection: the same component shows a file in the side pane and as a page. */

import type { AssetHost } from '../host.ts'
import type { Info, Kind } from '../model.ts'
import type { Transfer } from '../data/source.ts'
import type { PackageInput } from '../unity/package.ts'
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
  /** The content as it is asked for (`store.content.pieces`): a package is not loaded as a whole. Without it, `load` does. */
  pieces?: () => PackageInput
  /** Of a package: has a button that asks to import its files. */
  importable?: boolean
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
  /** The files of this package are to be imported: `PackageImport.vue`'s `open`. */
  import: []
}
