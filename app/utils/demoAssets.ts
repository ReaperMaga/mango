/**
 * Files for the browser preview's asset collections (`composables/mockAssets.ts`), made on the spot: small models, pictures
 * and sounds that are real, so a viewer opens them. Every one comes out the same each time. Plain Node testable.
 */

const text = (s: string) => new TextEncoder().encode(s)

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** The same numbers from 0 to 1 for the same seed. */
export function random(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 0x1_0000_0000
  }
}

/* ---------------------------------------------------------------- pictures */

/** Red, green, blue and, for a picture with transparency, alpha, each 0 to 255. */
export type Paint = (x: number, y: number) => number[]

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(text(type), 4)
  out.set(data, 8)
  let crc = 0xFFFFFFFF
  for (let i = 4; i < data.length + 8; i++) crc = CRC[(crc ^ out[i]!) & 255]! ^ (crc >>> 8)
  view.setUint32(data.length + 8, (crc ^ 0xFFFFFFFF) >>> 0)
  return out
}

const BLOCK = 0xFFFF
/** How long `png` comes out. It is not compressed, so a list can say the size of a picture nobody has made yet. */
export function pngSize(w: number, h: number, alpha = false): number {
  const raw = h * (1 + w * (alpha ? 4 : 3))
  return 8 + 25 + 12 + 2 + raw + Math.ceil(raw / BLOCK) * 5 + 4 + 12
}

export function png(w: number, h: number, paint: Paint, alpha = false): Uint8Array {
  const depth = alpha ? 4 : 3
  const raw = new Uint8Array(h * (1 + w * depth))
  for (let y = 0, at = 0; y < h; y++) {
    at++ // the row's filter: none
    for (let x = 0; x < w; x++) {
      const c = paint(x, y)
      for (let i = 0; i < depth; i++) raw[at++] = c[i] ?? 255
    }
  }
  const zipped: Uint8Array[] = [Uint8Array.of(0x78, 1)]
  for (let at = 0; at < raw.length; at += BLOCK) {
    const part = raw.subarray(at, at + BLOCK)
    const n = part.length
    zipped.push(Uint8Array.of(at + BLOCK >= raw.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255), part)
  }
  let [a, b] = [1, 0]
  for (const v of raw) { a = (a + v) % 65521; b = (b + a) % 65521 }
  zipped.push(Uint8Array.of(b >> 8, b & 255, a >> 8, a & 255))
  const head = new Uint8Array(13)
  const view = new DataView(head.buffer)
  view.setUint32(0, w)
  view.setUint32(4, h)
  head.set([8, alpha ? 6 : 2], 8)
  return join([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', join(zipped)), chunk('IEND', new Uint8Array())])
}

/** A TGA, 32 bits, not compressed: a format browsers do not show. */
export function tga(w: number, h: number, paint: Paint): Uint8Array {
  const out = new Uint8Array(18 + w * h * 4)
  // Top row first, 8 bits of alpha.
  out.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 32, 0x28])
  for (let y = 0, at = 18; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r = 0, g = 0, b = 0, a = 255] = paint(x, y)
      out.set([b, g, r, a], at)
      at += 4
    }
  }
  return out
}

/** Smooth noise that tiles over `size` pixels, 0 to 1. */
export function noise(size: number, cells: number, seed: number): (x: number, y: number) => number {
  const next = random(seed)
  const grid = Array.from({ length: cells * cells }, next)
  const value = (x: number, y: number) => grid[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)]!
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (px, py) => {
    const [x, y] = [px / size * cells, py / size * cells]
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [ease(x - x0), ease(y - y0)]
    return (value(x0, y0) * (1 - u) + value(x0 + 1, y0) * u) * (1 - v) + (value(x0, y0 + 1) * (1 - u) + value(x0 + 1, y0 + 1) * u) * v
  }
}

export const checker = (cell: number, a: number[], b: number[]): Paint => (x, y) => ((Math.floor(x / cell) + Math.floor(y / cell)) % 2 ? a : b)

/** Two colours mixed by noise in three sizes. */
export function clouds(size: number, seed: number, a: number[], b: number[]): Paint {
  const layers = [4, 9, 27].map((cells, i) => noise(size, cells, seed + i))
  return (x, y) => {
    const n = layers[0]!(x, y) * 0.55 + layers[1]!(x, y) * 0.3 + layers[2]!(x, y) * 0.15
    return a.map((v, i) => Math.round(v + (b[i]! - v) * n))
  }
}

/** A normal map of bumps. */
export function normals(size: number, cells: number, seed: number, strength = 6): Paint {
  const h = noise(size, cells, seed)
  return (x, y) => {
    const [dx, dy] = [(h(x - 1, y) - h(x + 1, y)) * strength, (h(x, y + 1) - h(x, y - 1)) * strength]
    const l = Math.hypot(dx, dy, 1)
    return [dx / l, dy / l, 1 / l].map(v => Math.round((v * 0.5 + 0.5) * 255))
  }
}

/* ---------------------------------------------------------------- models */

export interface Mesh {
  positions: number[]
  normals: number[]
  indices: number[]
  uvs?: number[]
  /** Red, green, blue, 0 to 1. */
  colors?: number[]
}

/** A box around the origin, each side with the whole texture. */
export function box(w: number, h: number, d: number): Mesh {
  const m: Mesh & { uvs: number[] } = { positions: [], normals: [], indices: [], uvs: [] }
  const size = [w / 2, h / 2, d / 2]
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [1, -1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
      const first = m.positions.length / 3
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const p = [0, 0, 0]
        p[axis] = side * size[axis]!
        p[u] = a * side * size[u]!
        p[v] = b * size[v]!
        const n = [0, 0, 0]
        n[axis] = side
        m.positions.push(...p)
        m.normals.push(...n)
        m.uvs.push((a + 1) / 2, (1 - b) / 2)
      }
      m.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  return m
}

/** A mesh from triangles that share no corners, so each is flat. */
function facets(triangles: number[][][]): Mesh {
  const m: Mesh = { positions: [], normals: [], indices: [] }
  for (const [a, b, c] of triangles as [number[], number[], number[]][]) {
    const n = normalOf(a, b, c)
    for (const p of [a, b, c]) {
      m.indices.push(m.indices.length)
      m.positions.push(...p)
      m.normals.push(...n)
    }
  }
  return m
}

function normalOf(a: number[], b: number[], c: number[]): number[] {
  const [u, v] = [b.map((x, i) => x - a[i]!), c.map((x, i) => x - a[i]!)]
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
  const l = Math.hypot(...n) || 1
  return n.map(x => x / l)
}

/** A ball with few corners, each pushed in or out. */
export function rock(seed: number, size = 1): Mesh {
  const t = (1 + Math.sqrt(5)) / 2
  const corners = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  const faces = '0 11 5 0 5 1 0 1 7 0 7 10 0 10 11 1 5 9 5 11 4 11 10 2 10 7 6 7 1 8 3 9 4 3 4 2 3 2 6 3 6 8 3 8 9 4 9 5 2 4 11 6 2 10 8 6 7 9 8 1'.split(' ').map(Number)
  const next = random(seed)
  const pushed = new Map<string, number[]>()
  const out = (p: number[]) => {
    const l = Math.hypot(...p)
    const unit = p.map(x => x / l)
    const key = unit.map(x => x.toFixed(3)).join()
    let at = pushed.get(key)
    if (!at) {
      const r = size * (0.78 + next() * 0.4)
      pushed.set(key, at = [unit[0]! * r, unit[1]! * r * 0.7, unit[2]! * r])
    }
    return at
  }
  const triangles: number[][][] = []
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => corners[faces[i + k]!]!) as [number[], number[], number[]]
    const mid = (p: number[], q: number[]) => p.map((x, k) => (x + q[k]!) / 2)
    const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)]
    for (const f of [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]) triangles.push(f.map(out))
  }
  return facets(triangles)
}

/** A ring, its colour going round the wheel. */
export function torus(radius: number, tube: number, around = 48, across = 20): Mesh {
  const m: Mesh & { colors: number[] } = { positions: [], normals: [], indices: [], colors: [] }
  for (let i = 0; i <= around; i++) {
    for (let j = 0; j <= across; j++) {
      const [u, v] = [i / around * Math.PI * 2, j / across * Math.PI * 2]
      const n = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)]
      m.positions.push(Math.cos(u) * radius + n[0]! * tube, n[1]! * tube, Math.sin(u) * radius + n[2]! * tube)
      m.normals.push(...n)
      m.colors.push(...[0, 2, 4].map(k => 0.5 + 0.45 * Math.cos(u + k)))
      if (i < around && j < across) {
        const [a, b] = [i * (across + 1) + j, (i + 1) * (across + 1) + j]
        m.indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  return m
}

/** A tapering column with `sides` sides, standing on the ground. */
export function column(sides: number, bottom: number, top: number, height: number): Mesh {
  const ring = (r: number, y: number) => Array.from({ length: sides }, (_, i) => [Math.cos(i / sides * Math.PI * 2) * r, y, Math.sin(i / sides * Math.PI * 2) * r])
  const [low, high] = [ring(bottom, 0), ring(top, height)]
  return facets(low.flatMap((a, i) => {
    const j = (i + 1) % sides
    const [b, c, d] = [low[j]!, high[j]!, high[i]!]
    return [[a, d, c], [a, c, b], [[0, 0, 0], a, b], [[0, height, 0], c, d]]
  }))
}

export interface GlbPart {
  name: string
  mesh: Mesh
  color?: [number, number, number]
  metallic?: number
  roughness?: number
  /** A PNG, inside the file. */
  texture?: Uint8Array
  at?: [number, number, number]
}

/** The first part turns once and hops in `seconds`. */
export interface GlbMove { name: string; seconds: number }

/** A binary glTF: each part a mesh with a material of its own. */
export function glb(parts: GlbPart[], move?: GlbMove): Uint8Array {
  const bytes: Uint8Array[] = []
  let length = 0
  const bufferViews: object[] = []
  const accessors: object[] = []
  function view(data: Uint8Array, target?: number): number {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length, ...(target ? { target } : {}) })
    bytes.push(data, new Uint8Array(-data.length & 3))
    length += data.length + (-data.length & 3)
    return bufferViews.length - 1
  }
  function floats(values: number[], size: number, type: string, target?: number): number {
    const at = view(new Uint8Array(Float32Array.from(values).buffer), target)
    const every = Array.from({ length: size }, (_, k) => values.filter((_, i) => i % size === k))
    accessors.push({
      bufferView: at, componentType: 5126, count: values.length / size, type,
      min: every.map(v => Math.fround(v.reduce((a, b) => Math.min(a, b)))), max: every.map(v => Math.fround(v.reduce((a, b) => Math.max(a, b)))),
    })
    return accessors.length - 1
  }
  const images: object[] = []
  const meshes: object[] = []
  const materials: object[] = []
  for (const p of parts) {
    const { mesh } = p
    const attributes: Record<string, number> = { POSITION: floats(mesh.positions, 3, 'VEC3', 34962), NORMAL: floats(mesh.normals, 3, 'VEC3', 34962) }
    if (mesh.uvs) attributes.TEXCOORD_0 = floats(mesh.uvs, 2, 'VEC2', 34962)
    if (mesh.colors) attributes.COLOR_0 = floats(mesh.colors, 3, 'VEC3', 34962)
    accessors.push({ bufferView: view(new Uint8Array(Uint16Array.from(mesh.indices).buffer), 34963), componentType: 5123, count: mesh.indices.length, type: 'SCALAR' })
    const indices = accessors.length - 1
    if (p.texture) images.push({ bufferView: view(p.texture), mimeType: 'image/png' })
    materials.push({
      name: p.name,
      pbrMetallicRoughness: {
        baseColorFactor: [...(p.color ?? [1, 1, 1]), 1], metallicFactor: p.metallic ?? 0, roughnessFactor: p.roughness ?? 0.8,
        ...(p.texture ? { baseColorTexture: { index: images.length - 1 } } : {}),
      },
    })
    meshes.push({ name: p.name, primitives: [{ attributes, indices, material: materials.length - 1 }] })
  }
  const animations = move && [{
    name: move.name,
    samplers: [
      { input: floats([0, 0.25, 0.5, 0.75, 1].map(t => t * move.seconds), 1, 'SCALAR'), output: floats([0, 1, 2, 3, 4].flatMap(i => [0, Math.sin(i * Math.PI / 4), 0, Math.cos(i * Math.PI / 4)]), 4, 'VEC4') },
      { input: floats([0, 0.5, 1].map(t => t * move.seconds), 1, 'SCALAR'), output: floats([0, 1, 0].flatMap(y => [0, 1, 2].map(k => (parts[0]!.at?.[k] ?? 0) + (k === 1 ? y * 0.5 : 0))), 3, 'VEC3') },
    ],
    channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }, { sampler: 1, target: { node: 0, path: 'translation' } }],
  }]
  const json = text(JSON.stringify({
    asset: { version: '2.0', generator: 'Mango preview' },
    scene: 0,
    scenes: [{ nodes: parts.map((_, i) => i) }],
    nodes: parts.map((p, i) => ({ name: p.name, mesh: i, ...(p.at ? { translation: p.at } : {}) })),
    meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength: length }],
    ...(images.length ? { images, textures: images.map((_, source) => ({ source })) } : {}),
    ...(animations ? { animations } : {}),
  }))
  const head = (words: number[]) => new Uint8Array(Uint32Array.from(words).buffer)
  const pad = -json.length & 3
  return join([
    head([0x46546C67, 2, 12 + 8 + json.length + pad + 8 + length]),
    head([json.length + pad, 0x4E4F534A]), json, new Uint8Array(pad).fill(32),
    head([length, 0x004E4942]), ...bytes,
  ])
}

/** An OBJ that names its material in `library`. */
export function obj(name: string, library: string, m: Mesh): Uint8Array {
  const rows = (tag: string, values: number[], size: number) =>
    Array.from({ length: values.length / size }, (_, i) => `${tag} ${values.slice(i * size, (i + 1) * size).map(v => v.toFixed(5)).join(' ')}`)
  const corner = (i: number) => `${i + 1}/${m.uvs ? i + 1 : ''}/${i + 1}`
  const faces = Array.from({ length: m.indices.length / 3 }, (_, i) => `f ${m.indices.slice(i * 3, i * 3 + 3).map(corner).join(' ')}`)
  return text([`mtllib ${library}`, `o ${name}`, ...rows('v', m.positions, 3), ...rows('vt', m.uvs ?? [], 2), ...rows('vn', m.normals, 3), `usemtl ${name}`, ...faces, ''].join('\n'))
}

/** A binary STL. */
export function stl(m: Mesh): Uint8Array {
  const count = m.indices.length / 3
  const out = new Uint8Array(84 + count * 50)
  const view = new DataView(out.buffer)
  out.set(text('Mango preview'))
  view.setUint32(80, count, true)
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [0, 1, 2].map(k => m.positions.slice(m.indices[i * 3 + k]! * 3, m.indices[i * 3 + k]! * 3 + 3)) as [number[], number[], number[]]
    ;[...normalOf(a, b, c), ...a, ...b, ...c].forEach((v, k) => view.setFloat32(84 + i * 50 + k * 4, v, true))
  }
  return out
}

/* ---------------------------------------------------------------- sounds */

/** A WAV, 16 bits, one channel. `wave` gives -1 to 1 for a time in seconds. */
export function wav(seconds: number, wave: (t: number) => number, rate = 22050): Uint8Array {
  const n = Math.round(seconds * rate)
  const out = new Uint8Array(44 + n * 2)
  const view = new DataView(out.buffer)
  out.set(text('RIFF'))
  view.setUint32(4, 36 + n * 2, true)
  out.set(text('WAVEfmt '), 8)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  out.set(text('data'), 36)
  view.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, wave(i / rate))) * 32767), true)
  return out
}

/* ---------------------------------------------------------------- a Unity project */

const UNITY = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n'
const NONE = '{fileID: 0}'
/** Unity's own cube, ball and cylinder. */
const SHAPES = { cube: 10202, ball: 10207, cylinder: 10206 }
type Three = [number, number, number]
const three = ([x, y, z]: Three) => `{x: ${x}, y: ${y}, z: ${z}}`

/** The `.meta` of a file: the id others name it by, and how Unity was told to import it. */
export const unityMeta = (guid: string, importer = 'DefaultImporter:\n  externalObjects: {}') => text(`fileFormatVersion: 2\nguid: ${guid}\n${importer}\n`)

export interface UnityMaterial { color?: Three; metal?: number; smooth?: number; glow?: Three; textures?: Record<string, string>; tiles?: number }
/** A `.mat` of the Standard shader. `textures`: the ids of pictures by the shader's names for them. */
export function unityMaterial(name: string, m: UnityMaterial): Uint8Array {
  const color = ([r, g, b]: Three) => `{r: ${r}, g: ${g}, b: ${b}, a: 1}`
  const textures = Object.entries(m.textures ?? {}).map(([slot, guid]) => `    - ${slot}:
        m_Texture: {fileID: 2800000, guid: ${guid}, type: 3}
        m_Scale: {x: ${m.tiles ?? 1}, y: ${m.tiles ?? 1}}
        m_Offset: {x: 0, y: 0}`)
  return text(`${UNITY}--- !u!21 &2100000
Material:
  serializedVersion: 6
  m_Name: ${name}
  m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}
  m_ShaderKeywords: ${[m.textures?._BumpMap && '_NORMALMAP', m.glow && '_EMISSION'].filter(Boolean).join(' ')}
  m_SavedProperties:
    serializedVersion: 3
    m_TexEnvs:${textures.length ? `\n${textures.join('\n')}` : ' []'}
    m_Floats:
    - _BumpScale: 1
    - _Glossiness: ${m.smooth ?? 0.3}
    - _Metallic: ${m.metal ?? 0}
    m_Colors:
    - _Color: ${color(m.color ?? [1, 1, 1])}
    - _EmissionColor: ${color(m.glow ?? [0, 0, 0])}
`)
}

export interface UnityPart {
  name: string
  /** One of Unity's own shapes, or a mesh of a model by its ids. */
  mesh: keyof typeof SHAPES | { guid: string; id: number }
  /** The id of its material. */
  material: string
  at?: Three
  size?: Three
}
/** A prefab: an empty object with the parts in it. */
export function unityPrefab(name: string, parts: UnityPart[]): Uint8Array {
  const id = (part: number, what: number) => (part + 1) * 1000 + what
  const object = (part: number, called: string, components: number[]) => `--- !u!1 &${id(part, 1)}
GameObject:
  m_Component:
${components.map(c => `  - component: {fileID: ${c}}`).join('\n')}
  m_Name: ${called}
  m_IsActive: 1
`
  const place = (part: number, at: Three, size: Three, father: string, children: number[]) => `--- !u!4 &${id(part, 4)}
Transform:
  m_GameObject: {fileID: ${id(part, 1)}}
  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}
  m_LocalPosition: ${three(at)}
  m_LocalScale: ${three(size)}
  m_Children:${children.length ? `\n${children.map(c => `  - {fileID: ${c}}`).join('\n')}` : ' []'}
  m_Father: ${father}
`
  return text([
    UNITY,
    object(-1, name, [id(-1, 4)]),
    place(-1, [0, 0, 0], [1, 1, 1], NONE, parts.map((_, i) => id(i, 4))),
    ...parts.flatMap((p, i) => [
      object(i, p.name, [id(i, 4), id(i, 33), id(i, 23)]),
      place(i, p.at ?? [0, 0, 0], p.size ?? [1, 1, 1], `{fileID: ${id(-1, 4)}}`, []),
      `--- !u!33 &${id(i, 33)}
MeshFilter:
  m_GameObject: {fileID: ${id(i, 1)}}
  m_Mesh: ${typeof p.mesh === 'string' ? `{fileID: ${SHAPES[p.mesh]}, guid: 0000000000000000e000000000000000, type: 0}` : `{fileID: ${p.mesh.id}, guid: ${p.mesh.guid}, type: 3}`}
--- !u!23 &${id(i, 23)}
MeshRenderer:
  m_GameObject: {fileID: ${id(i, 1)}}
  m_Enabled: 1
  m_Materials:
  - {fileID: 2100000, guid: ${p.material}, type: 2}
`,
    ]),
  ].join(''))
}

/** Paths to contents: a small one, each file with its `.meta`. */
function unityProject(): [string, Uint8Array][] {
  const guid = (n: number) => `a55e7${String(n).padStart(27, '0')}`
  const [BRICKS, BUMPS, PLANKS, WALL, WOOD, BRASS, GLOW, IRON, BARREL, LAMP, STALL] = Array.from({ length: 11 }, (_, i) => guid(i + 1)) as [string, string, string, string, string, string, string, string, string, string, string]
  const size = 256
  /** How deep in the mortar: 0 on a brick. */
  const joint = (x: number, y: number) => {
    const row = Math.floor(y / 32)
    const [u, v] = [(x + (row % 2) * 32) % 64, y % 32]
    return Math.max(0, 1 - Math.min(u, 63 - u, v, 31 - v) / 3)
  }
  const [burnt, mortar] = [clouds(size, 61, [128, 52, 36], [190, 92, 62]), clouds(size, 71, [150, 144, 134], [186, 180, 170])]
  const bricks = png(size, size, (x, y) => (joint(x, y) > 0.35 ? mortar(x, y) : burnt(x, y)))
  const bumps = png(size, size, (x, y) => {
    const h = (a: number, b: number) => -joint((a + size) % size, (b + size) % size)
    const [dx, dy] = [h(x - 1, y) - h(x + 1, y), h(x, y + 1) - h(x, y - 1)]
    const l = Math.hypot(dx, dy, 1)
    return [dx / l, dy / l, 1 / l].map(v => Math.round((v * 0.5 + 0.5) * 255))
  })
  const grain = clouds(size, 81, [112, 72, 42], [172, 122, 76])
  const planks = png(size, size, (x, y) => grain(x * 4 % size, y).map(v => (y % 64 < 3 ? v * 0.45 : v)))
  const texture = 'TextureImporter:\n  textureType: 0'
  const native = 'NativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 2100000'
  const post = (x: number): UnityPart => ({ name: 'Post', mesh: 'cube', material: WOOD, at: [x, 1.1, -0.6], size: [0.1, 2.2, 0.1] })
  const files: [string, string, Uint8Array, string?][] = [
    ['Textures/bricks_color.png', BRICKS, bricks, texture],
    ['Textures/bricks_normal.png', BUMPS, bumps, 'TextureImporter:\n  textureType: 1'],
    ['Textures/planks_color.png', PLANKS, planks, texture],
    ['Materials/Bricks.mat', WALL, unityMaterial('Bricks', { textures: { _MainTex: BRICKS, _BumpMap: BUMPS }, tiles: 2, smooth: 0.15 }), native],
    ['Materials/Planks.mat', WOOD, unityMaterial('Planks', { textures: { _MainTex: PLANKS }, smooth: 0.25 }), native],
    ['Materials/Brass.mat', BRASS, unityMaterial('Brass', { color: [0.89, 0.72, 0.36], metal: 1, smooth: 0.78 }), native],
    ['Materials/Iron.mat', IRON, unityMaterial('Iron', { color: [0.2, 0.21, 0.23], metal: 0.9, smooth: 0.45 }), native],
    ['Materials/Lamp Glow.mat', GLOW, unityMaterial('Lamp Glow', { color: [1, 0.86, 0.6], glow: [1, 0.7, 0.32], smooth: 0.6 }), native],
    ['Models/keg.obj', BARREL, obj('Keg', 'keg.mtl', column(14, 0.36, 0.36, 0.9)), 'ModelImporter:\n  serializedVersion: 19\n  fileIDToRecycleName:\n    4300000: Keg\n  externalObjects: {}\n  meshes:\n    globalScale: 1\n    useFileScale: 1'],
    ['Prefabs/Street Lamp.prefab', LAMP, unityPrefab('Street Lamp', [
      { name: 'Foot', mesh: 'cylinder', material: IRON, at: [0, 0.1, 0], size: [0.5, 0.1, 0.5] },
      { name: 'Pole', mesh: 'cylinder', material: IRON, at: [0, 1.4, 0], size: [0.12, 1.3, 0.12] },
      { name: 'Ring', mesh: 'cylinder', material: BRASS, at: [0, 2.7, 0], size: [0.3, 0.05, 0.3] },
      { name: 'Light', mesh: 'ball', material: GLOW, at: [0, 2.98, 0], size: [0.5, 0.5, 0.5] },
    ]), 'PrefabImporter:\n  externalObjects: {}'],
    ['Prefabs/Market Stall.prefab', STALL, unityPrefab('Market Stall', [
      { name: 'Wall', mesh: 'cube', material: WALL, at: [0, 0.45, 0], size: [2.4, 0.9, 0.5] },
      { name: 'Counter', mesh: 'cube', material: WOOD, at: [0, 0.95, 0], size: [2.6, 0.1, 0.7] },
      post(-1.15), post(1.15),
      { name: 'Roof', mesh: 'cube', material: WOOD, at: [0, 2.25, -0.15], size: [2.8, 0.1, 1.4] },
      { name: 'Keg', mesh: { guid: BARREL, id: 4300000 }, material: WOOD, at: [1.7, 0, 0.2] },
      { name: 'Bell', mesh: 'ball', material: BRASS, at: [-0.8, 1.1, 0], size: [0.2, 0.2, 0.2] },
    ]), 'PrefabImporter:\n  externalObjects: {}'],
  ]
  return files.flatMap(([path, id, bytes, importer]) => [[`Unity/${path}`, bytes], [`Unity/${path}.meta`, unityMeta(id, importer)]] as [string, Uint8Array][])
}

/* ---------------------------------------------------------------- the collections */

/** Path to content. */
export function kitbash(): Map<string, Uint8Array> {
  const sine = (hz: number, t: number) => Math.sin(t * hz * Math.PI * 2)
  const fade = (t: number, speed: number) => Math.exp(-t * speed)
  const grain = clouds(128, 5, [118, 78, 44], [168, 118, 70])
  const wood = png(128, 128, (x, y) => {
    const c = grain(x, y * 4 % 128)
    return x % 32 < 2 || y < 4 || y > 123 ? c.map(v => v * 0.5) : c
  })
  const paint = clouds(128, 31, [150, 52, 38], [196, 84, 52])
  const hiss = random(9)
  const wind = random(21)
  let low = 0
  const leaf: Paint = (x, y) => {
    const [u, v] = [(x - 64) / 64, (y - 64) / 60]
    const inside = Math.abs(u) < 0.62 * (1 - v * v)
    return [70 + v * 20, 140 - Math.abs(u) * 60, 60, inside ? 255 : 0]
  }
  const files: [string, Uint8Array][] = [
    ['README.txt', text('Kitbash parts for blocking out levels.\nUnits are metres, Y is up.\n')],
    ['kit.json', text(`${JSON.stringify({ name: 'Kitbash', version: 3, units: 'm', up: 'Y', tags: ['blockout', 'props'], defaults: { roughness: 0.8, collision: 'box' } }, null, 2)}\n`)],
    ['Props/Crates/crate.glb', glb([{ name: 'Crate', mesh: box(1, 1, 1), texture: wood }])],
    ['Props/Crates/crate_long.glb', glb([{ name: 'Crate long', mesh: box(2, 0.8, 0.8), texture: wood }])],
    ['Props/Crates/crate_stack.glb', glb([
      { name: 'Lower', mesh: box(1, 1, 1), texture: wood, at: [0, 0.5, 0] },
      { name: 'Upper', mesh: box(0.7, 0.7, 0.7), color: [0.55, 0.62, 0.7], metallic: 0.8, roughness: 0.35, at: [0.1, 1.35, 0.05] },
    ])],
    ['Props/Barrel/barrel.obj', obj('barrel', 'barrel.mtl', box(0.6, 0.9, 0.6))],
    ['Props/Barrel/barrel.mtl', text('newmtl barrel\nKa 0.1 0.1 0.1\nKd 0.9 0.9 0.9\nKs 0.2 0.2 0.2\nNs 40\nmap_Kd barrel_color.png\n')],
    ['Props/Barrel/barrel_color.png', png(128, 128, (x, y) => (y % 48 < 6 ? [92, 96, 104] : paint(x, y)))],
    ['Props/ring.glb', glb([{ name: 'Ring', mesh: torus(1, 0.34), roughness: 0.4 }])],
    ['Props/pickup_spinning.glb', glb([{ name: 'Pickup', mesh: rock(4, 0.5), color: [0.95, 0.62, 0.2], metallic: 0.6, roughness: 0.3 }], { name: 'Spin', seconds: 2 })],
    ['Props/rivet.stl', stl(column(12, 0.5, 0.35, 0.3))],
    ['Props/crate_with_a_really_long_name_that_somebody_exported_from_a_scene_called_final_final_v2_do_not_touch (copy) (2).glb', glb([{ name: 'Crate', mesh: box(1.2, 1.2, 1.2), color: [0.7, 0.66, 0.6] }])],
    ['Nature/Rocks/rock_01.glb', glb([{ name: 'Rock 1', mesh: rock(11), color: [0.46, 0.45, 0.43], roughness: 0.95 }])],
    ['Nature/Rocks/rock_02.glb', glb([{ name: 'Rock 2', mesh: rock(12, 1.6), color: [0.42, 0.38, 0.34], roughness: 0.95 }])],
    ['Nature/Rocks/rock_moss.glb', glb([{ name: 'Rock', mesh: rock(13, 1.2), color: [0.32, 0.42, 0.24], roughness: 1 }])],
    ['Nature/tree_lowpoly.glb', glb([
      { name: 'Trunk', mesh: column(7, 0.16, 0.1, 0.9), color: [0.38, 0.26, 0.17] },
      { name: 'Crown', mesh: column(8, 0.8, 0, 1.1), color: [0.24, 0.45, 0.26], at: [0, 0.7, 0] },
      { name: 'Top', mesh: column(8, 0.55, 0, 0.9), color: [0.28, 0.5, 0.29], at: [0, 1.3, 0] },
    ])],
    ['Nature/leaf.png', png(128, 128, leaf, true)],
    ['Architecture/column.glb', glb([
      { name: 'Shaft', mesh: column(16, 0.3, 0.25, 3), color: [0.84, 0.81, 0.75], at: [0, 0.2, 0] },
      { name: 'Base', mesh: box(0.9, 0.2, 0.9), color: [0.75, 0.72, 0.66], at: [0, 0.1, 0] },
      { name: 'Capital', mesh: box(0.8, 0.2, 0.8), color: [0.75, 0.72, 0.66], at: [0, 3.3, 0] },
    ])],
    ['Architecture/wall_2m.stl', stl(box(2, 2.5, 0.2))],
    ['Architecture/step.stl', stl(box(1.2, 0.18, 0.3))],
    ['Textures/checker.png', png(256, 256, checker(32, [226, 226, 230], [138, 142, 150]))],
    ['Textures/checker_small.png', png(64, 64, checker(8, [240, 190, 70], [60, 52, 48]))],
    ['Textures/noise.png', png(256, 256, clouds(256, 1, [10, 10, 10], [245, 245, 245]))],
    ['Textures/concrete_color.png', png(256, 256, clouds(256, 7, [120, 118, 114], [176, 172, 166]))],
    ['Textures/concrete_normal.png', png(256, 256, normals(256, 24, 7))],
    ['Textures/grass_color.png', png(256, 256, clouds(256, 17, [48, 82, 34], [116, 150, 62]))],
    ['Textures/bumps_normal.png', png(256, 256, normals(256, 8, 3, 9))],
    ['Textures/wide_gradient.png', png(512, 64, (x, y) => [x / 2, 90 + y, 255 - x / 2])],
    ['Textures/glass.png', png(128, 128, (x, y) => [170, 210, 230, 60 + ((x + y) % 64 < 10 ? 120 : 0)], true)],
    ['Textures/rust.tga', tga(128, 128, clouds(128, 41, [96, 44, 24], [186, 104, 58]))],
    ['Sounds/blip.wav', wav(0.18, t => sine(880 + t * 1400, t) * fade(t, 14) * 0.7)],
    ['Sounds/hit.wav', wav(0.5, t => (hiss() * 2 - 1) * fade(t, 16) * 0.8 + sine(70, t) * fade(t, 9) * 0.5)],
    ['Sounds/coin.wav', wav(0.45, t => sine(t < 0.08 ? 988 : 1319, t) * fade(t, 6) * 0.5)],
    // Whole turns of every tone, so its end meets its start.
    ['Sounds/Loops/hum_loop.wav', wav(2, t => sine(110, t) * 0.35 + sine(165, t) * 0.2 * (0.6 + 0.4 * sine(1, t)) + sine(55, t) * 0.2)],
    ['Sounds/Ambience/wind.wav', wav(24, (t) => {
      low += (wind() * 2 - 1 - low) * 0.03
      return low * 4 * (0.45 + 0.3 * sine(0.125, t) + 0.15 * sine(0.33, t)) * Math.min(1, t, 24 - t)
    }, 16000)],
    ['Shaders/water.glsl', text(`#version 300 es
precision highp float;

uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
in vec2 vUv;
out vec4 color;

float wave(vec2 p, float speed) {
  return sin(p.x * 12.0 + uTime * speed) * cos(p.y * 9.0 - uTime * speed * 0.7);
}

void main() {
  float h = wave(vUv, 1.2) * 0.6 + wave(vUv.yx * 1.7, 0.8) * 0.4;
  color = vec4(mix(uDeep, uShallow, h * 0.5 + 0.5), 0.9);
}
`)],
    ['Shaders/dissolve.glsl', text('uniform sampler2D uNoise;\nuniform float uAmount;\n\nvoid main() {\n  if (texture(uNoise, vUv).r < uAmount) discard;\n}\n')],
    ...unityProject(),
    ['Baked/level01.lightcache', Uint8Array.from({ length: 48_213 }, ((next) => () => next() * 256)(random(77)))],
  ]
  return new Map(files)
}

const STRESS_SIZE = 64
export const STRESS_BYTES = pngSize(STRESS_SIZE, STRESS_SIZE)

/** The picture of one of thousands of tiles: its own colours and shape. */
export function stressPicture(i: number): Uint8Array {
  const next = random(i * 7919 + 1)
  const [a, b] = [0, 1].map(() => [40 + next() * 200, 40 + next() * 200, 40 + next() * 200]) as [number[], number[]]
  const [r, round, cx, cy] = [10 + next() * 18, next() < 0.5, 20 + next() * 24, 20 + next() * 24]
  return png(STRESS_SIZE, STRESS_SIZE, (x, y) => {
    const [dx, dy] = [Math.abs(x - cx), Math.abs(y - cy)]
    return (round ? Math.hypot(dx, dy) : Math.max(dx, dy)) < r ? b : a.map(v => v * (0.6 + y / STRESS_SIZE * 0.4))
  })
}
