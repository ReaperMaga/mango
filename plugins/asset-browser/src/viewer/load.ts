/** A model from its file to something a scene can hold, and back out of memory. */
import {
  Box3, MeshStandardMaterial, Vector3, type AnimationClip, type BufferGeometry, type InstancedMesh, type Material, type Mesh,
  type MeshPhongMaterial, type Object3D, type PointsMaterial, type SkinnedMesh, type WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Info } from '../model.ts'
import {
  bounded, damaged, extOf, isAbort, isModel, lacksOf, LIMITS, sentence, throwIfAborted, tooLarge, ViewerError,
} from './formats.ts'
import { checkGltf, readGltf, writeGlb } from './gltf.ts'
import { materialsOf, texturesOf } from './pack.ts'
import { asker, checkFile, closedManager, prepare, type Ask, type Parsed } from './parse.ts'
import { normalisePath } from './paths.ts'
import type { PictureTools } from './pictures.ts'
import { dataUriBlob } from './refs.ts'
import { Textures } from './textures.ts'
import type { ModelSource } from './types.ts'
import { guidsOf } from './unity/project.ts'
import { shadeAsUnity } from './unity/shade.ts'

export interface Loaded {
  root: Object3D
  clips: AnimationClip[]
  info: Info
  missing: string[]
  /** Those of them that are files of a Unity project, by their ids. */
  lacks: string[]
  /** In the file's units, in the pose it opened in. */
  box: Box3
  /** Vertices in that pose, x, y and z in a row: enough of them to fit a picture around it. */
  points: Float32Array
  dispose(): void
}

export interface LoadOptions {
  renderer: WebGLRenderer
  /** Textures are made no larger than this. */
  side: number
  signal?: AbortSignal
}

export async function loadModel(source: ModelSource, tools: PictureTools, opts: LoadOptions): Promise<Loaded> {
  const { signal } = opts
  throwIfAborted(signal)
  const format = extOf(source.name)
  if (!isModel(format)) throw new ViewerError("This kind of model can't be shown.")
  checkFile(format, source.blob.size)
  const ask = asker(source.neighbour)
  const textures = new Textures(tools, ask, opts.side, signal)
  const urls: string[] = []
  let root: Object3D | null = null
  const dispose = () => {
    if (root) free(root)
    textures.close()
  }
  try {
    const parsed = await bounded(
      format === 'glb' || format === 'gltf'
        ? openGltf(source.blob, ask, textures, tools, opts, urls)
        : tools.workers.model(format, source.name, source.blob, ask, signal),
      signal,
    )
    root = parsed.root
    if (format !== 'glb' && format !== 'gltf') await bounded(textures.fill(parsed), signal)
    throwIfAborted(signal)
    tidy(root)
    if (format !== 'glb' && format !== 'gltf') root.traverse(node => materialsOf(node).forEach(shadeAsUnity))
    const { info: found, box, points } = measure(root)
    const missing = [...textures.missing]
    const lacks = guidsOf(missing)
    const info: Info = format === 'mat' ? { textures: pictures(root) } : found
    if (lacks.length) info.lacks = lacks.slice(0, 12)
    if (box.isEmpty()) throw new ViewerError('There is nothing to see in this file: it has no meshes.')
    if (parsed.clips.length) info.clips = parsed.clips.length
    return { root, clips: parsed.clips, info, missing, lacks, box, points, dispose }
  } catch (error) {
    dispose()
    if (isAbort(error)) throw error
    throw new ViewerError(sentence(error), lacksOf(error))
  } finally {
    for (const url of urls) URL.revokeObjectURL(url)
  }
}

async function openGltf(blob: Blob, ask: Ask, textures: Textures, tools: PictureTools, opts: LoadOptions, urls: string[]): Promise<Parsed> {
  const buffer = await blob.arrayBuffer()
  throwIfAborted(opts.signal)
  const file = readGltf(buffer)
  const { json } = file
  if (!(Number.parseFloat(json.asset?.version) >= 2)) throw new ViewerError('glTF files before version 2.0 are not supported.')
  checkGltf(json)
  let changed = false
  /** The loader fetches this itself: it gets an address inside this window, or none. */
  const place = async (entry: { uri?: unknown }, required: boolean) => {
    if (typeof entry.uri !== 'string') return
    const uri = entry.uri
    const found = dataUriBlob(uri) ?? (uri.startsWith('data:') ? null : await ask(uri))
    if (!found && required) throw new ViewerError(`This model keeps its shape in ${normalisePath(uri).split('/').pop()!.slice(0, 80)}, which is not here.`)
    if (!found) textures.missing.add(normalisePath(uri))
    entry.uri = found ? URL.createObjectURL(found) : 'blob:missing'
    if (found) urls.push(entry.uri as string)
    changed = true
  }
  const basis = new Set((json.textures ?? []).map((t: { extensions?: Record<string, { source?: number }> }) => t?.extensions?.KHR_texture_basisu?.source))
  await Promise.all([
    ...(json.buffers ?? []).map((b: { uri?: unknown }) => place(b, true)),
    ...(json.images ?? []).map((image: { uri?: unknown }, i: number) => (basis.has(i) ? place(image, false) : null)),
  ])
  throwIfAborted(opts.signal)

  const loader = new GLTFLoader(closedManager())
  const uses = (name: string) => [json.extensionsUsed, json.extensionsRequired].some(l => Array.isArray(l) && l.includes(name))
  if (uses('KHR_draco_mesh_compression')) loader.setDRACOLoader(await tools.decoders.draco())
  if (uses('KHR_texture_basisu')) loader.setKTX2Loader(await tools.decoders.ktx2(opts.renderer))
  if (uses('EXT_meshopt_compression') || uses('KHR_meshopt_compression')) loader.setMeshoptDecoder(tools.decoders.meshopt())
  loader.register(parser => {
    (parser as unknown as { textureLoader: unknown }).textureLoader = textures.loader()
    return { name: 'MANGO_textures' }
  })
  const gltf = await loader.parseAsync(file.bin ? (changed ? writeGlb(file) : buffer) : (json as unknown as ArrayBuffer), '')
  const root = gltf.scene ?? gltf.scenes[0]
  if (!root) throw damaged()
  prepare(root)
  return { root, clips: gltf.animations, blobs: new Map(), paths: new Map(), missing: [] }
}

/** Older formats' materials know only lamps; with these the room around the model lights them as it does the others. */
function tidy(root: Object3D): void {
  const made = new Map<Material, Material>()
  const better = (old: Material): Material => {
    const known = made.get(old)
    if (known) return known
    let material = old
    const phong = old as MeshPhongMaterial
    if (phong.isMeshPhongMaterial || (old as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial) {
      material = new MeshStandardMaterial({
        name: old.name, color: phong.color, map: phong.map, normalMap: phong.normalMap, normalScale: phong.normalScale, bumpMap: phong.bumpMap,
        bumpScale: phong.bumpScale, emissive: phong.emissive, emissiveMap: phong.emissiveMap, emissiveIntensity: phong.emissiveIntensity,
        aoMap: phong.aoMap, alphaMap: phong.alphaMap, displacementMap: phong.displacementMap, displacementScale: phong.displacementScale,
        displacementBias: phong.displacementBias, opacity: old.opacity, transparent: old.transparent, alphaTest: old.alphaTest, side: old.side,
        vertexColors: old.vertexColors, flatShading: phong.flatShading ?? false, metalness: 0,
        roughness: Math.min(1, Math.max(0.3, Math.sqrt(2 / ((phong.shininess ?? 5) + 2)))),
      })
      old.dispose()
    } else if ((old as PointsMaterial).isPointsMaterial) {
      const points = old as PointsMaterial
      if (!points.map) { points.sizeAttenuation = false; points.size = 2 }
    }
    made.set(old, material)
    return material
  }
  root.traverse(node => {
    const mesh = node as Mesh
    if (!mesh.material) return
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(better) : better(mesh.material)
    // Their bounds are those of the pose at rest: a clip would walk out of them and vanish.
    if ((mesh as unknown as SkinnedMesh).isSkinnedMesh || mesh.morphTargetInfluences?.length) mesh.frustumCulled = false
    // Clay and the others are for surfaces.
    if (!mesh.isMesh) for (const m of materialsOf(mesh)) m.allowOverride = false
  })
}

/** One picture may be there for two things. */
function pictures(root: Object3D): number {
  const sources = new Set<unknown>()
  root.traverse(node => { for (const material of materialsOf(node)) for (const [, texture] of texturesOf(material)) sources.add(texture.source) })
  return sources.size
}

/** Of every this many vertices one is looked at, where their number matters. */
const LOOKED_AT = 60_000

function measure(root: Object3D): { info: Info; box: Box3; points: Float32Array } {
  root.updateMatrixWorld(true)
  let triangles = 0, vertices = 0, meshes = 0
  const materials = new Set<Material>()
  const bones = new Set<Object3D>()
  const box = new Box3()
  const drawn: Mesh[] = []
  root.traverse(node => {
    if ((node as { isBone?: boolean }).isBone) bones.add(node)
    const mesh = node as Mesh
    const geometry = mesh.geometry as BufferGeometry | undefined
    if (!geometry || !mesh.material) return
    const count = geometry.getAttribute('position').count
    if (!count) return
    const copies = (mesh as unknown as InstancedMesh).isInstancedMesh ? (mesh as unknown as InstancedMesh).count : 1
    drawn.push(mesh)
    meshes++
    vertices += count * copies
    if (mesh.isMesh) triangles += Math.floor((geometry.index?.count ?? count) / 3) * copies
    for (const material of materialsOf(mesh)) materials.add(material)
    for (const bone of (mesh as unknown as SkinnedMesh).skeleton?.bones ?? []) bones.add(bone)
  })
  if (triangles > LIMITS.vertices * 4) throw tooLarge()

  const points: number[] = []
  const p = new Vector3()
  const each = Math.max(64, Math.floor(6000 / Math.max(1, drawn.length)))
  for (const mesh of drawn) {
    const position = mesh.geometry.getAttribute('position')
    const posed = (mesh as unknown as SkinnedMesh).isSkinnedMesh || !!mesh.morphTargetInfluences?.some(v => v)
    const instanced = mesh as unknown as InstancedMesh
    if (instanced.isInstancedMesh) {
      instanced.computeBoundingBox()
      corners(instanced.boundingBox!, mesh, box, points)
      continue
    }
    if (!posed) {
      const own = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!)
      // Around a turned node the turned box is too large: the vertices themselves are as exact as it gets.
      if (upright(mesh)) box.union(own.clone().applyMatrix4(mesh.matrixWorld))
    }
    const step = Math.max(1, Math.floor(position.count / (posed || !upright(mesh) ? LOOKED_AT : each)))
    const keep = Math.max(1, Math.floor(position.count / step / each))
    for (let i = 0, n = 0; i < position.count; i += step, n++) {
      if (mesh.isMesh) mesh.getVertexPosition(i, p)
      else p.fromBufferAttribute(position, i)
      p.applyMatrix4(mesh.matrixWorld)
      if (!Number.isFinite(p.x + p.y + p.z)) continue
      box.expandByPoint(p)
      if (n % keep === 0) points.push(p.x, p.y, p.z)
    }
  }
  const size = box.isEmpty() ? new Vector3() : box.getSize(new Vector3())
  return {
    info: {
      triangles, vertices, meshes, materials: materials.size, ...(bones.size ? { bones: bones.size } : {}),
      extent: [size.x, size.y, size.z],
    },
    box,
    points: new Float32Array(points),
  }
}

const upright = ({ matrixWorld: { elements: e } }: Object3D) => {
  const limit = 1e-6 * Math.max(...e.slice(0, 11).map(Math.abs))
  // Each axis lies along one axis of the world: no more than one entry in every column.
  return [0, 4, 8].every(c => [0, 1, 2].filter(r => Math.abs(e[c + r]!) > limit).length <= 1)
}

function corners(from: Box3, mesh: Object3D, box: Box3, points: number[]): void {
  for (let i = 0; i < 8; i++) {
    const p = new Vector3(i & 1 ? from.max.x : from.min.x, i & 2 ? from.max.y : from.min.y, i & 4 ? from.max.z : from.min.z).applyMatrix4(mesh.matrixWorld)
    box.expandByPoint(p)
    points.push(p.x, p.y, p.z)
  }
}

/** Everything the graphics card holds of it. */
function free(root: Object3D): void {
  root.traverse(node => {
    const mesh = node as Mesh
    mesh.geometry?.dispose()
    ;(node as SkinnedMesh).skeleton?.dispose()
    ;(node as InstancedMesh).isInstancedMesh && (node as InstancedMesh).dispose()
    for (const material of materialsOf(node)) {
      for (const [slot, texture] of texturesOf(material)) {
        texture.dispose()
        // A shader that is kept (below) still knows its last textures.
        texture.source.data = null
        ;(material as unknown as Record<string, unknown>)[slot] = null
      }
      release(material)
    }
  })
}

/**
 * Materials of models that are gone, kept a while: three deletes a shader with the last material using it, and the next
 * model nearly always wants the same one compiled again, which is most of the time a thumbnail takes.
 */
const kept: Material[] = []

function release(material: Material): void {
  if (kept.includes(material)) return
  kept.push(material)
  while (kept.length > 24) kept.shift()!.dispose()
}

export function releaseShaders(): void {
  for (const material of kept.splice(0)) material.dispose()
}

