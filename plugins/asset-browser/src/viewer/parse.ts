/** Reads a model file into three's objects: in the worker, or in the window when there is none. glTF is `load.ts`'s. */
import {
  AnimationClip, BufferAttribute, BufferGeometry, Group, LoadingManager, Mesh, MeshStandardMaterial, Object3D, Points, PointsMaterial,
  type InterleavedBufferAttribute, type Light, type Material, type MeshPhongMaterial,
} from 'three'
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js'
import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js'
import { buildMesh, VOXLoader } from 'three/examples/jsm/loaders/VOXLoader.js'
import { damaged, extOf, LIMITS, tooLarge, type ModelFormat } from './formats.ts'
import { candidates, fbxPaths } from './paths.ts'
import { collectBlobs } from './refs.ts'
import { zipTotal } from './sniff.ts'
import { ball } from './unity/shapes.ts'
import { firstMaterial, Materials, PLAIN } from './unity/material.ts'
import { dress, Prefabs } from './unity/prefab.ts'
import { Project } from './unity/project.ts'
import { provideDomParser } from './xml.ts'

export interface Parsed {
  root: Object3D
  clips: AnimationClip[]
  /** Pictures that were inside the file, by the name its textures have for them. */
  blobs: Map<string, Blob>
  /** The path a texture was written with, where the loader kept only its name. */
  paths: Map<string, string>
  missing: string[]
}

/** Another file by its path, as `Neighbour`, already tried in every form. */
export type Ask = (path: string) => Promise<Blob | null>

/** No loader gets to fetch anything. */
export function closedManager(): LoadingManager {
  return new LoadingManager().setURLModifier(url => (url.startsWith('blob:') ? url : 'blob:blocked'))
}

export function checkFile(format: ModelFormat, size: number): void {
  const text = format === 'obj' || format === 'gltf' || format === 'dae'
  const unity = format === 'prefab' || format === 'mat'
  if (size > (unity ? LIMITS.unityBytes : text ? LIMITS.textBytes : LIMITS.modelBytes)) throw tooLarge()
  if (!size) throw damaged()
}

const decode = (buffer: ArrayBuffer) => {
  const text = new TextDecoder().decode(buffer)
  // Files from old tools are not always UTF-8, and their texture names have to survive.
  return text.includes('\ufffd') ? new TextDecoder('windows-1252').decode(buffer) : text
}

export async function parseModel(format: ModelFormat, name: string, buffer: ArrayBuffer, ask: Ask): Promise<Parsed> {
  const manager = closedManager()
  const out: Parsed = { root: new Group(), clips: [], blobs: new Map(), paths: new Map(), missing: [] }
  const project = new Project(ask)
  const materials = new Materials(project)
  const inFile = <T>(parse: () => T) => collectBlobs(out.blobs, parse)
  const mesh = (geometry: BufferGeometry, material: Material) => {
    out.root.add(new Mesh(geometry, material))
  }
  switch (format) {
    case 'fbx':
      out.paths = fbxPaths(buffer)
      out.root = inFile(() => new FBXLoader(manager).parse(buffer, ''))
      break
    case 'obj': {
      const text = decode(buffer)
      const loader = new OBJLoader(manager)
      const names = new Set([...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].slice(0, 32).map(m => m[1]!))
      let materials = ''
      for (const path of names) {
        const blob = await ask(path)
        if (blob && blob.size < 50e6) materials += `${decode(await blob.arrayBuffer())}\n`
        else out.missing.push(path)
      }
      if (materials) {
        const made = new MTLLoader(manager).parse(materials, '')
        made.preload()
        loader.setMaterials(made)
      }
      out.root = loader.parse(text)
      // White, which three gives what has no material, hides the shape.
      if (!materials) out.root.traverse(node => (((node as Mesh).material as MeshPhongMaterial | undefined)?.color?.set(PLAIN)))
      break
    }
    case 'stl': {
      const geometry = new STLLoader(manager).parse(buffer) as BufferGeometry & { hasColors?: boolean }
      mesh(geometry, new MeshStandardMaterial({ color: PLAIN, roughness: 0.6, vertexColors: !!geometry.hasColors }))
      if (geometry.hasColors) ((out.root.children[0] as Mesh).material as MeshStandardMaterial).color.set(0xffffff)
      break
    }
    case 'ply': {
      const geometry = new PLYLoader(manager).parse(buffer)
      const vertexColors = geometry.hasAttribute('color')
      const color = vertexColors ? 0xffffff : PLAIN
      if (geometry.index?.count) mesh(geometry, new MeshStandardMaterial({ color, vertexColors, roughness: 0.7 }))
      else {
        geometry.setIndex(null)
        out.root.add(new Points(geometry, new PointsMaterial({ color, vertexColors })))
      }
      break
    }
    case '3ds':
      out.root = new TDSLoader(manager).parse(buffer, '')
      break
    case 'dae': {
      provideDomParser()
      const read = new ColladaLoader(manager).parse(decode(buffer), '')
      if (!read?.scene) throw damaged()
      out.root = read.scene
      break
    }
    case '3mf':
      if (zipTotal(buffer) > LIMITS.unpacked) throw tooLarge()
      provideDomParser()
      out.root = inFile(() => new ThreeMFLoader(manager).parse(buffer))
      break
    case 'usdz':
      if (zipTotal(buffer) > LIMITS.unpacked) throw tooLarge()
      out.root = inFile(() => new USDLoader(manager).parse(buffer))
      break
    case 'vox': {
      const read = new VOXLoader(manager).parse(buffer) as { scene?: Object3D | null; chunks: Parameters<typeof buildMesh>[0][] } | undefined
      if (!read) throw damaged()
      if (read.scene) out.root = read.scene
      else for (const chunk of read.chunks) out.root.add(buildMesh(chunk))
      break
    }
    case 'mat':
      mesh(ball(), await materials.here(firstMaterial(buffer)))
      break
    case 'prefab': {
      const prefabs = new Prefabs(project, materials, async (file, blob, near) => parseModel(extOf(file) as ModelFormat, file, await blob.arrayBuffer(), near))
      out.root = await prefabs.open(buffer)
      out.blobs = prefabs.blobs
      break
    }
    default: throw new Error(`${format} is not read here`)
  }
  if (!out.root) throw damaged()
  out.clips = out.root.animations ?? []
  // Beside a model from a Unity project is what its importer was told, other materials among it.
  if (format === 'fbx' || format === 'obj' || format === 'dae' || format === '3ds') await dress(out.root, await project.importer(), name, project, materials, ask)
  out.missing.push(...project.missing)
  out.root.name ||= name
  prepare(out.root)
  return out
}

type Drawn = Object3D & { geometry?: BufferGeometry; count?: number }

/**
 * What every model gets before it is shown, in the worker because it goes over every vertex: normals where the file
 * has none, bounds, and a look at how much there is.
 */
export function prepare(root: Object3D): void {
  const lights: Light[] = []
  const done = new Set<BufferGeometry>()
  let vertices = 0
  root.traverse(node => {
    if ((node as Light).isLight) lights.push(node as Light)
    const geometry = (node as Drawn).geometry
    if (!geometry || done.has(geometry)) return
    done.add(geometry)
    const position = geometry.getAttribute('position') as BufferAttribute | InterleavedBufferAttribute | undefined
    if (!position) {
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(0), 3))
      return
    }
    vertices += position.count
    if (vertices > LIMITS.vertices) throw tooLarge()
    if ((node as Mesh).isMesh && !geometry.getAttribute('normal')) geometry.computeVertexNormals()
    if (!geometry.boundingBox) {
      if (!position.normalized && !(position as InterleavedBufferAttribute).isInterleavedBufferAttribute) heal(position.array)
      geometry.computeBoundingBox()
    }
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  })
  // The viewer has its own light, so that every model is seen in the same.
  for (const light of lights) {
    if (light.children.length) light.intensity = 0
    else light.removeFromParent()
  }
}

/** One vertex that is not a number would leave the whole model without a size. */
function heal(array: ArrayLike<number> & { [i: number]: number }): void {
  if (!(array instanceof Float32Array)) return
  for (let i = 0; i < array.length; i++) if (!Number.isFinite(array[i])) array[i] = 0
}

/** `neighbour`, asked for a path in each of its forms. */
export function asker(neighbour: (path: string) => Promise<Blob | null>): Ask {
  return async path => {
    for (const form of candidates(path)) {
      const blob = await neighbour(form)
      if (blob) return blob
    }
    return null
  }
}
