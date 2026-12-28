/** Finds and decodes the pictures a model's textures name, in the file, beside it, never on the network. */
import { Texture, TextureSource, type Object3D } from 'three'
import { checkSize, isAbort, isNative, throwIfAborted } from './formats.ts'
import { materialsOf, texturesOf } from './pack.ts'
import { isRemote, normalisePath } from './paths.ts'
import type { Ask, Parsed } from './parse.ts'
import { decodeAny, formatFor, loadImage, type PictureTools } from './pictures.ts'
import { dataUriBlob, isRef } from './refs.ts'
import { HEAD, pictureSize } from './sniff.ts'

interface Filled { source: TextureSource<unknown>; pixels: boolean; flipY: boolean }

export class Textures {
  readonly missing = new Set<string>()
  private readonly bitmaps: ImageBitmap[] = []
  private readonly seen = new Map<string, Promise<Filled | null>>()
  private readonly tools: PictureTools
  private readonly ask: Ask
  private readonly side: number
  private readonly signal: AbortSignal | undefined
  private closed = false
  blobs = new Map<string, Blob>()
  paths = new Map<string, string>()

  constructor(tools: PictureTools, ask: Ask, side: number, signal?: AbortSignal) {
    this.tools = tools
    this.ask = ask
    this.side = side
    this.signal = signal
  }

  /** The picture `ref` names; null when it is not there or cannot be read, which `missing` then says. */
  get(ref: string, flip: boolean): Promise<Filled | null> {
    const key = `${flip} ${ref}`
    let found = this.seen.get(key)
    if (!found) this.seen.set(key, found = this.find(ref, flip))
    return found
  }

  private async find(ref: string, flip: boolean): Promise<Filled | null> {
    const path = this.paths.get(ref) ?? ref
    const inside = ref.startsWith('blob:') || ref.startsWith('data:')
    let there = false
    try {
      const blob = this.blobs.get(ref) ?? dataUriBlob(ref)
        ?? (ref.startsWith('blob:') ? await (await fetch(ref)).blob() : isRemote(ref) ? null : await this.ask(path))
      throwIfAborted(this.signal)
      there = !!blob
      if (blob) return await this.decode(blob, inside ? '' : blob instanceof File ? blob.name : path, flip)
    } catch (error) {
      if (isAbort(error)) throw error
    }
    // By its id a file is there or not: one that is there and cannot be read is not waited for.
    if (!inside && !(there && path.startsWith('unity:'))) this.missing.add(normalisePath(path))
    return null
  }

  private async decode(blob: Blob, name: string, flip: boolean): Promise<Filled | null> {
    const head = new Uint8Array(await blob.slice(0, HEAD).arrayBuffer())
    // TGA has no mark to know it by.
    const ext = formatFor(name, head) || (/tga|targa/i.test(blob.type) || !name ? 'tga' : '')
    if (!isNative(ext)) {
      if (!ext) return null
      const pixels = await decodeAny(ext, blob, { encode: false, side: this.side }, this.tools, this.signal)
      return 'data' in pixels ? { source: new TextureSource({ ...pixels }), pixels: true, flipY: flip } : null
    }
    const size = pictureSize(head)
    if (size) checkSize(size.width, size.height)
    const by = size ? Math.min(1, this.side / Math.max(size.width, size.height)) : 1
    try {
      if (ext === 'svg') throw new Error('not a bitmap')
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: flip ? 'flipY' : 'none',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
        ...(by < 1 ? { resizeWidth: Math.max(1, Math.round(size!.width * by)), resizeHeight: Math.max(1, Math.round(size!.height * by)), resizeQuality: 'medium' } : {}),
      })
      if (this.closed) { bitmap.close(); return null }
      this.bitmaps.push(bitmap)
      // Already turned over, which a bitmap can only be while it is decoded.
      return { source: new TextureSource(bitmap), pixels: false, flipY: false }
    } catch {
      return { source: new TextureSource(await loadImage(blob)), pixels: false, flipY: flip }
    }
  }

  apply(texture: Texture, filled: Filled): void {
    texture.source = filled.source as TextureSource<never>
    texture.flipY = filled.flipY
    if (filled.pixels) (texture as Texture & { isDataTexture?: boolean }).isDataTexture = true
    texture.needsUpdate = true
  }

  /** Gives every texture of a parsed model its picture, and takes those without one off their materials. */
  async fill(model: Parsed): Promise<void> {
    this.blobs = model.blobs
    this.paths = model.paths
    for (const path of model.missing) this.missing.add(normalisePath(path))
    const uses: { slots: Record<string, unknown>; slot: string; texture: Texture }[] = []
    const materials = new Set(collect(model.root))
    for (const material of materials) for (const [slot, texture] of texturesOf(material)) uses.push({ slots: material as never, slot, texture })
    await Promise.all(uses.map(async ({ slots, slot, texture }) => {
      const image: unknown = texture.source.data
      if (image && !isRef(image)) return
      const filled = image ? await this.get((image as { ref: string }).ref, texture.flipY) : null
      if (!filled) slots[slot] = null
      else if (isRef(texture.source.data)) this.apply(texture, filled)
    }))
  }

  /** The part of a loader glTF's reader asks for: same pictures, by the same way. */
  loader() {
    return {
      load: (url: string, onLoad: (texture: Texture) => void, _: unknown, onError: (error: unknown) => void) => {
        this.get(url, false).then(filled => {
          if (!filled) throw new Error(`No picture: ${url.slice(0, 200)}`)
          const texture = new Texture()
          this.apply(texture, filled)
          onLoad(texture)
        }).catch(onError)
      },
    }
  }

  close(): void {
    this.closed = true
    for (const bitmap of this.bitmaps) bitmap.close()
    this.bitmaps.length = 0
    this.blobs.clear()
    this.seen.clear()
  }
}

function* collect(root: Object3D) {
  const nodes: Object3D[] = []
  root.traverse(node => { nodes.push(node) })
  for (const node of nodes) yield* materialsOf(node)
}

