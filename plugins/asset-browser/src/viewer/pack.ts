/**
 * A model on its way out of the worker: vertices and key frames as typed arrays that are handed over, not copied, and
 * the rest (nodes, materials, skeletons) as three's own JSON.
 */
import {
  AnimationClip, BooleanKeyframeTrack, Box3, BufferAttribute, BufferGeometry, ColorKeyframeTrack, NumberKeyframeTrack, Object3D, ObjectLoader,
  QuaternionKeyframeTrack, Sphere, StringKeyframeTrack, TextureSource, Vector3, VectorKeyframeTrack, type InterleavedBufferAttribute, type InterpolationModes,
  type KeyframeTrack, type Material, type Mesh, type Texture, type TypedArray,
} from 'three'
import type { Parsed } from './parse.ts'
import { isRef } from './refs.ts'

interface PackedAttribute { array: TypedArray; size: number; normalized: boolean; name: string; gpuType?: number }
interface PackedGeometry {
  uuid: string
  name: string
  index: PackedAttribute | null
  attributes: Record<string, PackedAttribute>
  morphs: Record<string, PackedAttribute[]>
  relative: boolean
  groups: { start: number; count: number; materialIndex?: number }[]
  range: { start: number; count: number }
  box: number[] | null
  sphere: number[] | null
}
interface PackedTrack { name: string; type: string; times: ArrayLike<number>; values: ArrayLike<number>; mode: InterpolationModes }
interface PackedClip { name: string; duration: number; blendMode: number; tracks: PackedTrack[] }

export interface PackedModel {
  object: unknown
  geometries: PackedGeometry[]
  materials: unknown[]
  textures: unknown[]
  /** The pictures textures want, by the name of three's image. */
  images: Record<string, string>
  skeletons: unknown[]
  clips: PackedClip[]
  blobs: Map<string, Blob>
  paths: Map<string, string>
  missing: string[]
}

export const texturesOf = (material: Material): [slot: string, texture: Texture][] =>
  Object.entries(material).filter((e): e is [string, Texture] => (e[1] as Texture | null)?.isTexture === true)

export const materialsOf = (node: Object3D): Material[] => {
  const material = (node as Mesh).material as Material | Material[] | undefined
  return Array.isArray(material) ? material : material ? [material] : []
}

export function packModel(parsed: Parsed): { model: PackedModel; transfer: ArrayBuffer[] } {
  const { root, clips } = parsed
  const buffers = new Set<ArrayBuffer>()
  const keep = <T extends ArrayLike<number>>(array: T): T => {
    if (ArrayBuffer.isView(array) && array.buffer instanceof ArrayBuffer) buffers.add(array.buffer)
    return array
  }
  const attribute = (from: BufferAttribute | InterleavedBufferAttribute): PackedAttribute => {
    const a = (from as InterleavedBufferAttribute).isInterleavedBufferAttribute ? (from.clone() as unknown as BufferAttribute) : (from as BufferAttribute)
    return { array: keep(a.array as TypedArray), size: a.itemSize, normalized: a.normalized, name: a.name, gpuType: a.gpuType }
  }

  const geometries: PackedGeometry[] = []
  const images: Record<string, string> = {}
  // three writes down whatever these do not have yet: geometries and pictures are there already, as stubs.
  const meta = { geometries: {}, materials: {}, textures: {}, images: {}, shapes: {}, skeletons: {}, animations: {}, nodes: {} } as Record<string, Record<string, unknown>>
  root.updateMatrixWorld(true)
  root.traverse(node => {
    node.userData = {}
    node.animations = []
    const geometry = (node as Mesh).geometry as BufferGeometry | undefined
    if (geometry && !meta.geometries![geometry.uuid]) {
      meta.geometries![geometry.uuid] = {}
      geometries.push({
        uuid: geometry.uuid,
        name: geometry.name,
        index: geometry.index && attribute(geometry.index),
        attributes: Object.fromEntries(Object.entries(geometry.attributes).map(([k, a]) => [k, attribute(a as BufferAttribute)])),
        morphs: Object.fromEntries(Object.entries(geometry.morphAttributes).map(([k, l]) => [k, l!.map(a => attribute(a as BufferAttribute))])),
        relative: geometry.morphTargetsRelative,
        groups: geometry.groups,
        range: { ...geometry.drawRange },
        box: geometry.boundingBox && [...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray()],
        sphere: geometry.boundingSphere && [...geometry.boundingSphere.center.toArray(), geometry.boundingSphere.radius],
      })
    }
    for (const material of materialsOf(node)) {
      // What `unity/shade.ts` has to know.
      material.userData = material.userData.unity ? { unity: material.userData.unity } : {}
      for (const [, texture] of texturesOf(material)) {
        texture.userData = {}
        const image: unknown = texture.source.data
        if (isRef(image)) images[texture.source.uuid] = image.ref
        if (!image || isRef(image)) meta.images![texture.source.uuid] = { uuid: texture.source.uuid }
      }
    }
  })
  const { object } = root.toJSON(meta as never)
  const model: PackedModel = {
    object,
    geometries,
    materials: Object.values(meta.materials!),
    textures: Object.values(meta.textures!),
    images,
    skeletons: Object.values(meta.skeletons!),
    clips: clips.map(clip => ({
      name: clip.name,
      duration: clip.duration,
      blendMode: clip.blendMode,
      tracks: clip.tracks.map(t => ({ name: t.name, type: t.ValueTypeName, times: keep(t.times), values: keep(t.values), mode: t.getInterpolation() })),
    })),
    blobs: parsed.blobs,
    paths: parsed.paths,
    missing: parsed.missing,
  }
  return { model, transfer: [...buffers] }
}

type TrackClass = new (name: string, times: ArrayLike<number>, values: ArrayLike<number>, mode?: InterpolationModes) => KeyframeTrack
const TRACKS: Record<string, TrackClass> = {
  number: NumberKeyframeTrack, vector: VectorKeyframeTrack, quaternion: QuaternionKeyframeTrack, color: ColorKeyframeTrack,
  bool: BooleanKeyframeTrack as unknown as TrackClass, string: StringKeyframeTrack as unknown as TrackClass,
}

export function unpackModel(model: PackedModel): Parsed {
  const attribute = (p: PackedAttribute) => {
    const a = new BufferAttribute(p.array, p.size, p.normalized)
    a.name = p.name
    if (p.gpuType !== undefined) a.gpuType = p.gpuType as typeof a.gpuType
    return a
  }
  const geometries: Record<string, BufferGeometry> = {}
  for (const g of model.geometries) {
    const geometry = new BufferGeometry()
    Object.assign(geometry, { uuid: g.uuid })
    geometry.name = g.name
    if (g.index) geometry.setIndex(attribute(g.index))
    for (const [name, a] of Object.entries(g.attributes)) geometry.setAttribute(name, attribute(a))
    for (const [name, all] of Object.entries(g.morphs)) (geometry.morphAttributes as Record<string, BufferAttribute[]>)[name] = all.map(attribute)
    geometry.morphTargetsRelative = g.relative
    geometry.groups = g.groups
    geometry.drawRange = g.range
    if (g.box) geometry.boundingBox = new Box3().setFromArray(g.box)
    if (g.sphere) geometry.boundingSphere = new Sphere(new Vector3().fromArray(g.sphere), g.sphere[3])
    geometries[g.uuid] = geometry
  }
  const loader = new ObjectLoader()
  const sources: Record<string, TextureSource<unknown>> = {}
  for (const texture of model.textures as { image?: string }[]) {
    if (!texture.image) continue
    const ref = model.images[texture.image]
    sources[texture.image] ??= new TextureSource(ref === undefined ? null : { ref })
  }
  const textures = loader.parseTextures(model.textures as never, sources as never)
  const materials = loader.parseMaterials(model.materials as never, textures as never)
  const root = loader.parseObject(model.object as never, geometries as never, materials as never, textures as never, {} as never) as Object3D
  const skeletons = loader.parseSkeletons(model.skeletons as never, root as never)
  loader.bindSkeletons(root, skeletons as never)
  const clips = model.clips.map(c => new AnimationClip(
    c.name, c.duration, c.tracks.map(t => new (TRACKS[t.type] ?? NumberKeyframeTrack)(t.name, t.times, t.values, t.mode)), c.blendMode as 2500,
  ))
  return { root, clips, blobs: model.blobs, paths: model.paths, missing: model.missing }
}
