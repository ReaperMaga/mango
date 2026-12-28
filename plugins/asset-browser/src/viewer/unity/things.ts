/** What a prefab or a model is made of, in Unity's numbers, and as three's objects in the end. */
import { Bone, Group, Matrix4, Mesh, Skeleton, SkinnedMesh, type BufferGeometry, type Material, type Object3D } from 'three'
import { onShape } from './material.ts'

/** Things in one prefab, with all the prefabs in it. */
export const MOST_THINGS = 50_000

export interface Shape {
  geometry: BufferGeometry
  /** How many materials it has room for. */
  slots: number
  /** The bones it hangs on by their names, and where they were when it was put on them. */
  skin: { names: string[]; binds: Matrix4[] } | null
}

export interface Drawn {
  shape: Shape | null
  materials: (Material | null)[]
  on: boolean
  /** Follows bones, if its shape has any. */
  skinned: boolean
}

export interface Thing {
  name: string
  on: boolean
  position: number[]
  rotation: number[]
  scale: number[]
  drawn: Drawn | null
  children: Thing[]
}

export const thing = (name: string): Thing => ({ name, on: true, position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], drawn: null, children: [] })

export function* below(root: Thing): Generator<Thing> {
  const next = [root]
  // A file may say that something is in itself.
  const seen = new Set<Thing>()
  while (next.length) {
    const one = next.pop()!
    if (seen.has(one)) continue
    seen.add(one)
    yield one
    next.push(...one.children)
  }
}

/** Everything that is seen; `plain` is where nobody put a material. x points the other way in three. */
export function build(root: Thing, plain: Material): Object3D {
  const bones = new Map<Thing, Bone>()
  /** What a skinned mesh hangs on. */
  const hung = new Map<Drawn, Thing[]>()
  const names = new Map<Thing, Map<string, Thing>>()
  const visible = (one: Thing): Drawn | null => (one.on && one.drawn?.on && one.drawn.shape ? one.drawn : null)
  const hang = (one: Thing, above: Thing[]) => {
    if (!one.on) return
    const drawn = visible(one)
    const wanted = drawn?.skinned && drawn.shape!.skin?.names
    // Nearest first: the same model may be there many times.
    for (let i = above.length - 1; wanted && i >= 0; i--) {
      let known = names.get(above[i]!)
      if (!known) {
        names.set(above[i]!, known = new Map())
        for (const inner of below(above[i]!)) if (!known.has(inner.name)) known.set(inner.name, inner)
      }
      const found = wanted.map(name => known.get(name))
      if (!found.every(b => b !== undefined)) continue
      hung.set(drawn, found)
      for (const b of found) if (!bones.has(b)) bones.set(b, new Bone())
      break
    }
    for (const child of one.children) hang(child, [...above, one])
  }
  hang(root, [])

  const skinned: [SkinnedMesh, Drawn][] = []
  const make = (one: Thing): Object3D | null => {
    if (!one.on) return null
    const drawn = visible(one)
    const children = one.children.map(make).filter(c => c !== null)
    const bone = bones.get(one)
    if (!drawn && !bone && !children.length) return null
    const mesh = drawn && dress(drawn)
    const node = bone ?? mesh ?? new Group()
    if (bone && mesh) bone.add(mesh)
    node.name = one.name
    const [x, y, z] = one.position, [qx, qy, qz, qw] = one.rotation, [sx, sy, sz] = one.scale
    node.position.set(-x!, y!, z!)
    node.quaternion.set(qx!, -qy!, -qz!, qw!)
    if (node.quaternion.lengthSq() > 0) node.quaternion.normalize()
    else node.quaternion.identity()
    node.scale.set(sx!, sy!, sz!)
    if (children.length) node.add(...children)
    return node
  }
  const dress = (drawn: Drawn): Mesh => {
    const shape = drawn.shape!
    const fitted = Array.from({ length: shape.slots }, (_, i) => {
      const material = drawn.materials[i] ?? drawn.materials.at(-1) ?? plain
      return onShape(material, shape.geometry)
    })
    const material = fitted.length === 1 ? fitted[0]! : fitted
    if (!hung.has(drawn)) return new Mesh(shape.geometry, material)
    const mesh = new SkinnedMesh(shape.geometry, material)
    skinned.push([mesh, drawn])
    return mesh
  }
  const made = make(root) ?? new Group()
  made.updateMatrixWorld(true)
  for (const [mesh, drawn] of skinned) mesh.bind(new Skeleton(hung.get(drawn)!.map(b => bones.get(b)!), drawn.shape!.skin!.binds), new Matrix4())
  return made
}
