/**
 * A model file as Unity imports it: a tree of objects with Unity's ids for them, in metres. three has read it; here it gets the shape
 * that prefabs talk about.
 */
import { BufferAttribute, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Mesh, type Object3D, type SkinnedMesh } from 'three'
import { materialsOf } from '../pack.ts'
import type { Parsed } from '../parse.ts'
import { CLASSES, hashedId, ROOT, ROOT_PATH } from './ids.ts'
import { MATERIAL } from './material.ts'
import { asList, asMap, asNumber, asRef, asText, type Ref, type YamlMap } from './yaml.ts'
import { MOST_THINGS, thing, type Shape, type Thing } from './things.ts'
import { tooLarge } from '../formats.ts'

export interface Found { thing: Thing; part: Part }
/** Something that was put into a prefab, and what the ids in its own file stand for. */
export interface Placed {
  root: Thing
  find(id: string): Found | null
  /** All of them. */
  ids(): Iterable<[string, Found]>
}
type Known = [Part | 'mesh' | 'material', number]
export type Part = 'object' | 'transform' | 'renderer' | 'filter'
const PARTS: Record<string, Part> = { GameObject: 'object', Transform: 'transform', MeshRenderer: 'renderer', SkinnedMeshRenderer: 'renderer', MeshFilter: 'filter' }

interface Node { name: string; path: string; matrix: Matrix4; shape: Shape | null; materials: Material[]; skinned: boolean; children: Node[] }
/** Where the loader wrote the name down as it was. */
interface Read extends Object3D { ID?: number }
const nameOf = (node: Object3D) => (node.userData.originalName as string | undefined) ?? node.name

/** What stands for other materials than its own: `externalObjects` in its `.meta`. */
export function remapped(importer: YamlMap): Map<string, Ref> {
  const out = new Map<string, Ref>()
  for (const one of asList(importer.externalObjects).map(asMap)) {
    const first = asMap(one.first)
    const ref = asRef(one.second)
    if (ref?.guid && /:Material$/.test(asText(first.type))) out.set(asText(first.name), ref)
  }
  return out
}

/** Before 2017.3, and where it was left so, Unity took materials by their name from beside the model. */
export function materialPaths(importer: YamlMap, model: string, material: Material): string[] {
  const how = asMap(importer.materials)
  if (!('materials' in importer) || asText(how.materialLocation) === '1' || asNumber(how.materialImportMode, 1) === 0) return []
  const file = ((material as { map?: { name?: string; source: { data?: { ref?: string } } } }).map?.source.data?.ref ?? '').split(/[/\\]/).pop()!.replace(/\.[^.]*$/, '')
  const stem = model.replace(/\.[^.]*$/, '')
  const name = { 0: file || material.name, 1: material.name, 2: `${stem}-${material.name}` }[asNumber(how.materialName)] ?? ''
  return name && !/[/\\]/.test(name) ? [`Materials/${name}.mat`] : []
}

export class Model {
  /** Its own materials by their names, replaced where the `.meta` says so. */
  readonly materials: Material[]
  private readonly nodes: Node[] = []
  private readonly root: Node
  private readonly table = new Map<string, string>()
  private readonly scale: number
  private hashed: Map<string, Known> | null = null

  constructor(parsed: Parsed, importer: YamlMap, options: { file: string }) {
    const { root } = parsed
    const meshes = asMap(importer.meshes)
    const unit = asNumber(meshes.useFileScale, 1) === 0 || !/\.fbx$/i.test(options.file) ? 1 : (Number(root.userData.unitScaleFactor) || 1) / 100
    const scale = (asNumber(meshes.globalScale, 1) || 1) * unit
    const shapes = new Map<BufferGeometry, { shape: Shape; order: number[] }>()
    const read = (from: Read, turned: Matrix4 | null): Node => {
      if (this.nodes.length >= MOST_THINGS) throw tooLarge()
      const mesh = from as Mesh
      const drawn = mesh.isMesh && mesh.geometry.getAttribute('position')?.count ? mesh : null
      let known = drawn && shapes.get(drawn.geometry)
      if (drawn && !known) shapes.set(drawn.geometry, known = shapeOf(drawn, scale))
      const own = materialsOf(from)
      const node: Node = {
        name: nameOf(from), path: '',
        matrix: turned ? turned.clone().multiply(from.matrix) : from.matrix.clone(),
        shape: known?.shape ?? null, materials: known ? known.order.map(i => own[i] ?? own[0]!) : [],
        skinned: !!(from as SkinnedMesh).isSkinnedMesh, children: [],
      }
      this.nodes.push(node)
      // A bone that two meshes hang on is there twice, one in the other.
      const next = [...from.children] as Read[]
      while (next.length) {
        const child = next.shift()!
        if (child.ID !== undefined && child.ID === from.ID) next.unshift(...child.children as Read[])
        else node.children.push(read(child, null))
      }
      return node
    }
    // The file as a whole has no name. A single group in it is returned in its place, turned if z is up there.
    const whole = root.userData.originalName === undefined && !(root as Mesh).isMesh
    const up = Math.abs(root.rotation.x + Math.PI / 2) < 1e-6 && new Quaternion().setFromRotationMatrix(root.matrix).angleTo(root.quaternion) > 1e-3
    const turned = up ? new Matrix4().makeRotationX(-Math.PI / 2) : null
    const tops = (whole ? [...root.children] : [root]).map(top => read(top as Read, turned))
    // Unity leaves out a level that has only one thing in it.
    const alone = tops.length === 1 && asNumber(meshes.preserveHierarchy) !== 1 && !/\.obj$/i.test(options.file)
    this.root = alone ? tops[0]! : { name: options.file.replace(/\.[^.]*$/, ''), path: '', matrix: new Matrix4(), shape: null, materials: [], skinned: false, children: tops }
    if (!alone) this.nodes.unshift(this.root)
    const place = (node: Node, path: string) => {
      node.path = path
      const taken = new Map<string, number>()
      for (const child of node.children) {
        const n = taken.get(child.name) ?? 0
        taken.set(child.name, n + 1)
        if (n) child.name = `${child.name} ${n}`
        place(child, `${path}/${child.name}`)
      }
    }
    place(this.root, ROOT_PATH)
    this.scale = scale
    this.materials = [...new Set(this.nodes.flatMap(n => n.materials))]

    for (const [id, name] of Object.entries(asMap(importer.fileIDToRecycleName))) this.table.set(id, asText(name))
    for (const one of asList(importer.internalIDToNameTable).map(asMap)) this.table.set(asText(Object.values(asMap(one.first))[0]), asText(one.second))
  }

  /** A new one of it, to be placed, and what the ids in it stand for. */
  instance(): Placed {
    const things = new Map<Node, Thing>()
    const make = (node: Node): Thing => {
      const out = thing(node.name)
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
      node.matrix.decompose(position, rotation, scale)
      out.position = [-position.x * this.scale, position.y * this.scale, position.z * this.scale]
      out.rotation = [rotation.x, -rotation.y, -rotation.z, rotation.w]
      out.scale = scale.toArray()
      if (node.shape) out.drawn = { shape: node.shape, materials: [...node.materials], on: true, skinned: node.skinned }
      out.children = node.children.map(make)
      // Farther away it looks simpler, and all of them are in the file.
      const near = new Set(node.children.map(c => /^(.*)_LOD0$/i.exec(c.name)?.[1]).filter(n => n !== undefined))
      node.children.forEach((c, i) => {
        const far = /^(.*)_LOD[1-9]\d*$/i.exec(c.name)
        if (far && near.has(far[1]!)) out.children[i]!.on = false
      })
      things.set(node, out)
      return out
    }
    const root = make(this.root)
    const found = ([part, at]: Known): Found | null => (part === 'mesh' || part === 'material' ? null : { thing: things.get(this.nodes[at]!)!, part })
    return {
      root,
      find: id => {
        const known = this.known(id)
        return known && found(known)
      },
      ids: () => {
        const out: [string, Found][] = []
        for (const id of [...this.hashes().keys(), ...this.table.keys()]) {
          const known = found(this.known(id) ?? ['mesh', 0])
          if (known) out.push([id, known])
        }
        return out
      },
    }
  }

  shape(id: string): { shape: Shape; skinned: boolean } | null {
    const [part, at] = this.known(id) ?? []
    const drawn = this.nodes.filter(n => n.shape)
    // An id of old, or from an importer that is not Unity's own: no doubt where there is only one.
    const node = part === 'mesh' ? this.nodes[at!] : drawn.length === 1 ? drawn[0] : null
    return node?.shape ? { shape: node.shape, skinned: node.skinned } : null
  }

  material(id: string): Material | null {
    const [part, at] = this.known(id) ?? []
    return part === 'material' ? this.materials[at!]! : this.materials.length === 1 ? this.materials[0]! : null
  }

  private hashes(): Map<string, Known> {
    if (this.hashed) return this.hashed
    const all: Map<string, Known> = this.hashed = new Map()
    const add = (id: string, part: Known[0], at: number) => { if (!all.has(id)) all.set(id, [part, at]) }
    const names = new Map<string, number>()
    const nth = (kind: string, name: string) => {
      const n = names.get(`${kind} ${name}`) ?? 0
      names.set(`${kind} ${name}`, n + 1)
      return n
    }
    this.nodes.forEach((node, at) => {
      const old = node === this.root ? ROOT : node.name
      const n = nth('GameObject', old)
      for (const [type, part] of Object.entries(PARTS)) {
        if (part !== 'object' && part !== 'transform' && !node.shape) continue
        add(hashedId(type, part === 'object' ? node.path : `${node.path}/${type}`), part, at)
        // As in 2018.3 and 2019.1.
        add(hashedId(type, old, n), part, at)
      }
      if (node.shape) add(hashedId('Mesh', node.name, nth('Mesh', node.name)), 'mesh', at)
    })
    this.materials.forEach((m, at) => add(hashedId('Material', m.name, nth('Material', m.name)), 'material', at))
    return all
  }

  private known(id: string): Known | null {
    const found = this.hashes().get(id)
    if (found) return found
    // Before that, a class number, a running one, and a table of names.
    const name = this.table.get(id)
    const cls = Math.floor(Number(id) / 100_000)
    if (name === undefined) return null
    if (cls === MATERIAL) {
      const at = this.materials.findIndex(m => m.name === name)
      return at < 0 ? null : ['material', at]
    }
    const at = name === ROOT ? this.nodes.indexOf(this.root) : this.nodes.findIndex(n => n.name === name)
    const part = cls === 43 ? 'mesh' : PARTS[CLASSES[cls] ?? '']
    return at < 0 || !part ? null : [part, at]
  }
}

/** In metres, with one part for each material it uses: the first face's is the first. */
function shapeOf(mesh: Mesh, scale: number): { shape: Shape; order: number[] } {
  const { geometry } = mesh
  if (scale !== 1) geometry.scale(scale, scale, scale)
  // Faces it could make stay at rest.
  geometry.morphAttributes = {}
  const { groups } = geometry
  const order = [...new Set(groups.map(g => g.materialIndex ?? 0))]
  if (order.length < 2) geometry.clearGroups()
  else {
    const count = geometry.index?.count ?? geometry.getAttribute('position').count
    if (groups.length > order.length) {
      // Each run of faces would be drawn on its own.
      const sorted = new Uint32Array(count)
      const parts: [number, number][] = []
      let end = 0
      for (const at of order) {
        const start = end
        for (const g of groups) if ((g.materialIndex ?? 0) === at) for (let i = g.start; i < Math.min(count, g.start + g.count); i++) sorted[end++] = geometry.index ? geometry.index.getX(i) : i
        parts.push([start, end - start])
      }
      geometry.setIndex(new BufferAttribute(sorted, 1))
      geometry.clearGroups()
      parts.forEach(([start, n], i) => geometry.addGroup(start, n, i))
    } else for (const g of groups) g.materialIndex = order.indexOf(g.materialIndex ?? 0)
  }
  const { skeleton, bindMatrix } = mesh as SkinnedMesh
  const by = new Matrix4().makeScale(scale, scale, scale)
  const back = by.clone().invert()
  const skin = skeleton?.bones.every(b => b) && skeleton.bones.length
    ? { names: skeleton.bones.map(nameOf), binds: skeleton.boneInverses.map(m => by.clone().multiply(m).multiply(bindMatrix).multiply(back)) }
    : null
  return { shape: { geometry, slots: Math.max(1, order.length), skin }, order: order.length ? order : [0] }
}
