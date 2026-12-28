/** The Asset Browser's store: what its components are built on. One per window. */

import type { AssetHost } from '../host.ts'
import { createCollections, type CollectionsOptions } from './collections.ts'
import { createContent } from './content.ts'
import { createThumbs } from './thumbs.ts'
import { createUploads } from './uploads.ts'

export type { CollectionsOptions, LoadState, PlaceState } from './collections.ts'
export { Contents, type Filter, type Query, type Sort, type SortBy, type Tally } from './contents.ts'
export type { ContentCache, Pieces } from './content.ts'
export { formatOf, kindOf, mimeOf } from './kinds.ts'
export { nameProblem } from './names.ts'
export type { Thumb, Thumbs } from './thumbs.ts'
export type { AskTaken, OnTaken, UploadItem, Uploads, UploadsState } from './uploads.ts'

export type AssetStoreOptions = Omit<CollectionsOptions, 'host'> & { host: AssetHost }
export type AssetStore = ReturnType<typeof createAssetStore>

export function createAssetStore(options: AssetStoreOptions) {
  const base = createCollections(options)
  const content = createContent(base)
  const thumbs = createThumbs({ host: options.host, sourceOf: base.sourceOf, collectionOf: base.collectionOf, amend: base.amend, content })
  const uploads = createUploads(base)
  return {
    ...base,
    content,
    thumbs,
    uploads,
    dispose() {
      uploads.dispose()
      thumbs.dispose()
      content.clear()
      base.dispose()
    },
  }
}
