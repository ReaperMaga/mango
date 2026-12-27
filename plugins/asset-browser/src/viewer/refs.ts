/**
 * Loaders name the pictures they want; here they only write the name down. The pictures are fetched later, through
 * `neighbour` alone, so a model file never reaches the network and parsing needs no `document`.
 *
 * Importing this changes three's `ImageLoader` and `DataTextureLoader` for this bundle, which has no other use for them.
 */
import { DataTextureLoader, ImageLoader, Texture } from 'three'

/** Stands where a texture's image will be. */
export interface PictureRef { ref: string }
export const isRef = (image: unknown): image is PictureRef => typeof (image as PictureRef | null)?.ref === 'string'

ImageLoader.prototype.load = function (this: ImageLoader, url: string, onLoad?: (image: never) => void) {
  const image: PictureRef = { ref: String((this.path ?? '') + url) }
  // At once: three's own loader does so for a cached picture.
  onLoad?.(image as never)
  return image as never
} as typeof ImageLoader.prototype.load

DataTextureLoader.prototype.load = function (this: DataTextureLoader, url: string) {
  return new Texture({ ref: String((this.path ?? '') + url) }) as never
} as typeof DataTextureLoader.prototype.load

const EMBEDDED = 'blob:in-file/'

/** Runs `parse`, keeping the pictures it unpacks from the file: loaders make object URLs of them that nobody frees. */
export function collectBlobs<T>(blobs: Map<string, Blob>, parse: () => T): T {
  const own = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  URL.createObjectURL = object => {
    const url = EMBEDDED + blobs.size
    blobs.set(url, object as Blob)
    return url
  }
  try {
    return parse()
  } finally {
    if (own) Object.defineProperty(URL, 'createObjectURL', own)
  }
}

export function dataUriBlob(uri: string): Blob | null {
  const comma = uri.indexOf(',')
  if (!uri.startsWith('data:') || comma < 0) return null
  const head = uri.slice(5, comma)
  const type = head.split(';', 1)[0]!
  try {
    // Not fetch(): the dashboard's rules for where a page may connect to leave data: out.
    if (!/;base64/i.test(head)) return new Blob([decodeURIComponent(uri.slice(comma + 1))], { type })
    const text = atob(uri.slice(comma + 1).replace(/\s/g, ''))
    const bytes = new Uint8Array(text.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i)
    return new Blob([bytes], { type })
  } catch {
    return null
  }
}
