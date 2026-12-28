/**
 * A prefab, put together: its own objects, the prefabs and models placed in it with what was changed on them, their meshes and
 * materials. Everything is looked up by id; what is not there leaves a gap, never an error.
 */
import type { Material, Mesh, Object3D } from 'three'
import { extOf, isModel, LIMITS, tooLarge, ViewerError } from '../formats.ts'
import { byGuid, guidsOf, type Project } from './project.ts'
import type { Parsed } from '../parse.ts'
import { isRef } from '../refs.ts'
import { materialsOf, texturesOf } from '../pack.ts'
import { throughInstance } from './ids.ts'
import { MATERIAL, Materials, onShape, plain } from './material.ts'
import { materialPaths, Model, remapped, type Found, type Placed } from './model.ts'
import { BUILT_IN_SHAPES, builtInShape, savedShape } from './shapes.ts'
import { below, build, MOST_THINGS, thing, type Drawn, type Shape, type Thing } from './things.ts'
import { asList, asMap, asNumber, asRef, asText, unityDocs, type Ref, type UnityDoc, type Yaml, type YamlMap } from './yaml.ts'

const OBJECT = 1, TRANSFORM = 4, RENDERER = 23, FILTER = 33, MESH = 43, SKINNED = 137, LODS = 205, INSTANCE = 1001, RECT = 224
/** Prefabs in prefabs. */
const DEEP = 20
/** Formats Unity reads itself and this does too. */
const MODEL = /^(fbx|obj|dae|3ds)$/

export type ReadModel = (name: string, file: Blob, ask: (path: string) => Promise<Blob | null>) => Promise<Parsed>

/** Where a reference without a file points. */
interface Here { docs: Map<string, UnityDoc>; guid: string | null }

/** What is filled in once everything is where it belongs: other files are fetched all at once. */
interface Wish { drawn: Drawn; mesh: { ref: Ref; here: Here } | null; materials: { ref: Ref | null; here: Here }[] | null }

export class Prefabs {
  private readonly project: Project
  private readonly materials: Materials
  private readonly read: ReadModel
  private readonly models = new Map<string, Promise<Model | null>>()
  private readonly texts = new Map<string, Promise<Here | null>>()
  private readonly shapes = new Map<string, Promise<{ shape: Shape; skinned: boolean } | null>>()
  private readonly wishes = new Map<Drawn, Wish>()
  private count = 0
  /** On what has no material, or one that is not here. */
  private readonly none = plain()
  /** Pictures inside the models, by the names their textures have for them here. */
  readonly blobs = new Map<string, Blob>()

  constructor(project: Project, materials: Materials, read: ReadModel) {
    this.project = project
    this.materials = materials
    this.read = read
  }

  async open(bytes: ArrayBuffer): Promise<Object3D> {
    const { root } = await this.place(hereOf(unityDocs(bytes), null), [])
    await Promise.all([...this.wishes.values()].map(w => this.fulfil(w)))
    // Where it stood when it was saved says nothing.
    root.position = [0, 0, 0]
    root.on = true
    const out = build(root, this.none)
    let any = false
    out.traverse(node => { any ||= !!(node as { isMesh?: boolean }).isMesh })
    if (!any) {
      throw new ViewerError(this.project.missing.size
        ? 'The models this prefab is made of are not in this collection.'
        : [...below(root)].some(t => t.drawn) ? 'Nothing in this prefab can be shown: its models are in a format that is not read here.' : 'There is nothing to see in this prefab: it has no meshes.', guidsOf(this.project.missing))
    }
    return out
  }

  /* ---- objects */

  private async place(here: Here, chain: string[]): Promise<Placed> {
    if (chain.length > DEEP) throw tooLarge()
    const things = new Map<string, Found>()
    const docs = [...here.docs.values()]
    const of = (cls: number) => docs.filter(d => d.cls === cls && !d.stripped)
    for (const d of of(OBJECT)) {
      this.counted()
      const made = thing(asText(d.data.m_Name))
      made.on = asText(d.data.m_IsActive) !== '0'
      things.set(d.id, { thing: made, part: 'object' })
    }

    const instances = new Map<string, Placed>()
    await Promise.all(docs.filter(d => d.cls === INSTANCE).map(async d => {
      const source = asRef(d.data.m_SourcePrefab)?.guid
      const placed = source && !chain.includes(source) ? await this.instance(source, chain) : null
      if (placed) instances.set(d.id, placed)
    }))
    let index: Map<string, Found> | null = null
    /** What is in the prefabs placed here, by the ids it has here. Made when something is not found without. */
    const inside = () => {
      if (!index) {
        index = new Map()
        for (const [id, placed] of instances) for (const [inner, found] of placed.ids()) index.set(throughInstance(id, inner), found)
      }
      return index
    }
    const find = (id: string): Found | null => {
      const own = things.get(id)
      if (own) return own
      const doc = here.docs.get(id)
      if (doc?.stripped) {
        const placed = instances.get(asRef(doc.data.m_PrefabInstance ?? doc.data.m_PrefabInternal)?.id ?? '')
        const source = asRef(doc.data.m_CorrespondingSourceObject ?? doc.data.m_PrefabParentObject)
        const found = placed && source && placed.find(source.id)
        if (found) return found
      }
      return inside().get(id) ?? null
    }
    const thingOf = (v: Yaml | undefined): Thing | null => {
      const ref = asRef(v)
      return ref && find(ref.id)?.thing || null
    }

    const above = new Map<Thing, Thing | null>()
    for (const d of docs) {
      if (d.stripped || (d.cls !== TRANSFORM && d.cls !== RECT)) continue
      const own = thingOf(d.data.m_GameObject)
      if (!own) continue
      own.position = numbers(d.data.m_LocalPosition, 'xyz', own.position)
      own.rotation = numbers(d.data.m_LocalRotation, 'xyzw', own.rotation)
      own.scale = numbers(d.data.m_LocalScale, 'xyz', own.scale)
      things.set(d.id, { thing: own, part: 'transform' })
    }
    for (const d of docs) {
      if (d.stripped || (d.cls !== TRANSFORM && d.cls !== RECT)) continue
      const own = things.get(d.id)?.thing
      if (own) above.set(own, thingOf(d.data.m_Father))
    }
    for (const d of docs) if (d.cls === INSTANCE) {
      const placed = instances.get(d.id)
      if (!placed) continue
      const changes = asMap(d.data.m_Modification)
      this.change(placed, changes, here)
      // Before the 2022 releases these stood beside the other changes.
      for (const part of [changes, d.data]) {
        for (const ref of asList(part.m_RemovedGameObjects)) {
          const gone = placed.find(asRef(ref)?.id ?? '')
          if (gone) gone.thing.on = false
        }
        for (const ref of asList(part.m_RemovedComponents)) {
          const gone = placed.find(asRef(ref)?.id ?? '')
          if (gone?.part === 'renderer' || gone?.part === 'filter') gone.thing.drawn = null
        }
      }
      above.set(placed.root, thingOf(changes.m_TransformParent))
    }

    // Shapes and what they are painted with stand beside each other.
    const drawn = (t: Thing): Drawn => t.drawn ??= { shape: null, materials: [], on: false, skinned: false }
    const wish = (d: Drawn): Wish => {
      let w = this.wishes.get(d)
      if (!w) this.wishes.set(d, w = { drawn: d, mesh: null, materials: null })
      return w
    }
    for (const d of docs) {
      if (d.stripped || (d.cls !== RENDERER && d.cls !== FILTER && d.cls !== SKINNED)) continue
      const own = thingOf(d.data.m_GameObject)
      if (!own) continue
      things.set(d.id, { thing: own, part: d.cls === FILTER ? 'filter' : 'renderer' })
      const it = drawn(own)
      if (d.cls !== RENDERER) wish(it).mesh = meshOf(asRef(d.data.m_Mesh), here)
      if (d.cls === FILTER) continue
      it.skinned = d.cls === SKINNED
      // Some are only there for their shadow.
      it.on = asText(d.data.m_Enabled) !== '0' && asText(d.data.m_CastShadows) !== '3'
      wish(it).materials = asList(d.data.m_Materials).map(m => ({ ref: asRef(m), here }))
    }

    for (const d of of(LODS)) {
      const levels = asList(d.data.m_LODs).map(l => asList(asMap(l).renderers).map(r => thingOf(asMap(r).renderer)).filter(t => t !== null))
      const near = new Set(levels.find(l => l.length))
      for (const t of levels.flat()) if (!near.has(t) && t.drawn) t.drawn.on = false
    }

    // Whoever stands in itself, or in nothing, stands at the top.
    const tops: Thing[] = []
    for (const [one, up] of above) {
      let at: Thing | null | undefined = up
      for (let n = 0; at && at !== one && n < above.size; n++) at = above.get(at)
      if (up && at !== one) up.children.push(one)
      else tops.push(one)
    }
    let [root] = tops
    if (tops.length !== 1) {
      root = thing('')
      root.children = tops
    }
    return { root: root!, find, ids: () => [...inside(), ...things] }
  }

  private counted() {
    if (++this.count > MOST_THINGS) throw tooLarge()
  }

  private async instance(guid: string, chain: string[]): Promise<Placed | null> {
    const text = await this.text(guid)
    if (text) return text.docs.size ? this.place(text, [...chain, guid]) : null
    const placed = (await this.model(guid))?.instance()
    if (placed) for (const _ of below(placed.root)) this.counted()
    return placed ?? null
  }

  /** What was changed on a prefab where it is placed. */
  private change(placed: Placed, changes: YamlMap, here: Here) {
    for (const one of asList(changes.m_Modifications).map(asMap)) {
      const path = asText(one.propertyPath)
      const found = placed.find(asRef(one.target)?.id ?? '')
      if (!found) continue
      const { thing: t, part } = found
      const value = one.value
      const place = /^m_Local(Position|Rotation|Scale)\.([xyzw])$/.exec(path)
      if (place && part === 'transform') {
        const list = place[1] === 'Position' ? t.position : place[1] === 'Rotation' ? t.rotation : t.scale
        const at = 'xyzw'.indexOf(place[2]!)
        if (at < list.length) list[at] = asNumber(value, list[at])
      } else if (path === 'm_IsActive' && part === 'object') t.on = asText(value) !== '0'
      else if (path === 'm_Name' && part === 'object') t.name = asText(value) || t.name
      else if (!t.drawn || (part !== 'renderer' && part !== 'filter')) continue
      else if (path === 'm_Enabled') t.drawn.on = asText(value) !== '0'
      else if (path === 'm_CastShadows') t.drawn.on &&= asText(value) !== '3'
      else {
        const w: Wish = this.wishes.get(t.drawn) ?? { drawn: t.drawn, mesh: null, materials: null }
        const at = /^m_Materials\.Array\.(?:data\[(\d{1,3})\]|(size))$/.exec(path)
        if (path === 'm_Mesh') w.mesh = meshOf(asRef(one.objectReference), here)
        else if (at) {
          // What a model brought is a material already, and stays where nothing else is said.
          w.materials ??= []
          if (at[2]) w.materials.length = t.drawn.materials.length = Math.min(256, Math.max(0, asNumber(value)))
          else w.materials[Number(at[1])] = { ref: asRef(one.objectReference), here }
        } else continue
        this.wishes.set(t.drawn, w)
      }
    }
  }

  /* ---- what they look like */

  private async fulfil({ drawn, mesh, materials }: Wish): Promise<void> {
    if (!drawn.on) return
    const [shape, made] = await Promise.all([
      mesh && this.shape(mesh.ref, mesh.here),
      Promise.all(Array.from(materials ?? [], m => m && this.material(m.ref, m.here))),
    ])
    if (mesh) drawn.shape = shape?.shape ?? null
    made.forEach((m, i) => { if (m) drawn.materials[i] = m })
  }

  private shape(ref: Ref, here: Here): Promise<{ shape: Shape; skinned: boolean } | null> {
    const guid = ref.guid ?? here.guid
    const key = `${guid}/${ref.id}`
    let found = this.shapes.get(key)
    if (!found) this.shapes.set(key, found = this.findShape(ref, here))
    return found
  }

  private async findShape(ref: Ref, here: Here) {
    const whole = (geometry: ReturnType<typeof builtInShape>) => geometry && { shape: { geometry, slots: Math.max(1, geometry.groups.length), skin: null }, skinned: false }
    if (ref.guid === BUILT_IN_SHAPES) {
      const geometry = builtInShape(ref.id)
      // A box of three's has a group for each side.
      geometry?.clearGroups()
      return whole(geometry)
    }
    const text = ref.guid ? await this.text(ref.guid) : here
    if (!text) return (await this.model(ref.guid!))?.shape(ref.id) ?? null
    const doc = text.docs.get(ref.id)
    return whole(doc?.cls === MESH ? savedShape(doc.data) : null)
  }

  private async material(ref: Ref | null, here: Here): Promise<Material> {
    if (!ref) return this.none
    if (!ref.guid) {
      const doc = here.docs.get(ref.id)
      return doc?.cls === MATERIAL ? this.materials.here(doc) : this.none
    }
    const file = await this.project.file(ref.guid)
    if (!file) return this.none
    if (MODEL.test(extOf(file.name))) return (await this.model(ref.guid))?.material(ref.id) ?? this.none
    return this.materials.of(ref.guid, ref.id, file).catch(() => this.none)
  }

  /* ---- files */

  /** One of Unity's own; null when it is something else. */
  private text(guid: string): Promise<Here | null> {
    let found = this.texts.get(guid)
    if (!found) {
      this.texts.set(guid, found = (async () => {
        const file = await this.project.file(guid)
        if (!file) return hereOf([], guid)
        if (!/^(prefab|asset|mat|mesh)$/.test(extOf(file.name))) return null
        if (file.size > LIMITS.unityBytes) throw tooLarge()
        try {
          return hereOf(unityDocs(await file.arrayBuffer()), guid)
        } catch {
          return hereOf([], guid)
        }
      })())
    }
    return found
  }

  private model(guid: string): Promise<Model | null> {
    let found = this.models.get(guid)
    if (!found) this.models.set(guid, found = this.openModel(guid))
    return found
  }

  private async openModel(guid: string): Promise<Model | null> {
    const file = await this.project.file(guid)
    const ext = extOf(file?.name ?? '')
    if (!file || !isModel(ext) || !MODEL.test(ext)) return null
    const ask = (path: string) => this.project.get(`${byGuid(guid)}/at/${path}`)
    const [importer, parsed] = await Promise.all([this.project.importer(guid), this.read(file.name, file, ask).catch(() => null)])
    if (!parsed) return null
    // Two models may each have a picture of the same name.
    const named = new Set<object>()
    parsed.root.traverse(node => {
      for (const material of materialsOf(node)) {
        for (const [, texture] of texturesOf(material)) {
          const image: unknown = texture.source.data
          if (!isRef(image) || named.has(image) || image.ref.startsWith('unity:')) continue
          named.add(image)
          const inside = parsed.blobs.get(image.ref)
          if (inside) this.blobs.set(image.ref = `blob:in-model/${this.blobs.size}`, inside)
          else image.ref = `${byGuid(guid)}/at/${parsed.paths.get(image.ref) ?? image.ref}`
        }
        // What Unity makes of them does not look at the colours on the vertices.
        material.vertexColors = false
      }
    })
    await dress(parsed.root, importer, file.name, this.project, this.materials, ask)
    return new Model(parsed, importer, { file: file.name })
  }
}

/** Gives a model the materials that its `.meta` says to use. */
export async function dress(root: Object3D, importer: YamlMap, name: string, project: Project, materials: Materials, ask: (path: string) => Promise<Blob | null>): Promise<void> {
  const others = remapped(importer)
  const all = new Set<Material>()
  root.traverse(node => { for (const m of materialsOf(node)) all.add(m) })
  const made = new Map<Material, Material>()
  await Promise.all([...all].slice(0, 500).map(async old => {
    const ref = others.get(old.name)
    try {
      const file = ref && await project.file(ref.guid!)
      let better = file ? await materials.of(ref.guid!, ref.id, file) : null
      if (!better && !ref) {
        for (const path of materialPaths(importer, name, old)) {
          const found = await ask(path)
          if (found) better = await materials.of(path, '', found)
        }
      }
      if (better) made.set(old, better)
    } catch { /* its own is better than none */ }
  }))
  if (!made.size) return
  root.traverse(node => {
    const mesh = node as Object3D & { material?: Material | Material[] }
    if (!mesh.material) return
    const other = (m: Material) => (made.has(m) ? onShape(made.get(m)!, (mesh as Mesh).geometry) : m)
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(other) : other(mesh.material)
  })
}

const hereOf = (docs: UnityDoc[], guid: string | null): Here => ({ docs: new Map(docs.map(d => [d.id, d])), guid })
const meshOf = (ref: Ref | null, here: Here) => ref && { ref, here }
const numbers = (v: Yaml | undefined, keys: string, or: number[]) => [...keys].map((k, i) => asNumber(asMap(v)[k], or[i]))
