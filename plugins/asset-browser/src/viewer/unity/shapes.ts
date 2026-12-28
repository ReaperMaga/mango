/**
 * Shapes that are no model's: those Unity brings along, and meshes it saved itself (`.asset`, or inside a prefab). Unity's space is
 * left-handed and three's is not: x points the other way everywhere, and with it triangles are read the other way round.
 */
import { BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry } from 'three'
import { LIMITS } from '../formats.ts'
import { asList, asMap, asNumber, asText, type YamlMap } from './yaml.ts'

/** The file every project has its cubes and spheres from. */
export const BUILT_IN_SHAPES = '0000000000000000e000000000000000'

const BUILT_IN: Record<string, () => BufferGeometry> = {
  10202: () => new BoxGeometry(1, 1, 1),
  10206: () => new CylinderGeometry(0.5, 0.5, 2, 32),
  10207: () => new SphereGeometry(0.5, 32, 20),
  10208: () => new CapsuleGeometry(0.5, 1, 12, 32),
  // Ten metres wide, and seen from above.
  10209: () => new PlaneGeometry(10, 10, 10, 10).rotateX(-Math.PI / 2).rotateY(Math.PI),
  // Seen from where Unity's cameras look from.
  10210: () => new PlaneGeometry(1, 1).rotateY(Math.PI),
}
export const builtInShape = (id: string): BufferGeometry | null => BUILT_IN[id]?.() ?? null

/** What a material is shown on. The texture goes around twice: once would be twice as wide as it is high. */
export function ball(): BufferGeometry {
  const sphere = new SphereGeometry(1, 96, 64)
  const uv = sphere.getAttribute('uv') as BufferAttribute
  // Its seam is behind.
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 2 - 0.5)
  return sphere
}

/** Bytes, and how to read a number of them, by Unity's format numbers since 2019. */
const FORMATS: ([size: number, read: (v: DataView, at: number) => number] | undefined)[] = [
  [4, (v, at) => v.getFloat32(at, true)],
  [2, (v, at) => half(v.getUint16(at, true))],
  [1, (v, at) => v.getUint8(at) / 255],
  [1, (v, at) => Math.max(-1, v.getInt8(at) / 127)],
  [2, (v, at) => v.getUint16(at, true) / 65535],
  [2, (v, at) => Math.max(-1, v.getInt16(at, true) / 32767)],
  [1, (v, at) => v.getUint8(at)],
  [1, (v, at) => v.getInt8(at)],
  [2, (v, at) => v.getUint16(at, true)],
  [2, (v, at) => v.getInt16(at, true)],
  [4, (v, at) => v.getUint32(at, true)],
  [4, (v, at) => v.getInt32(at, true)],
]
function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1
  const power = (bits >> 10) & 31
  const rest = (bits & 1023) / 1024
  return sign * (power === 0 ? rest * 2 ** -14 : power === 31 ? 0 : (1 + rest) * 2 ** (power - 15))
}

function hexBytes(hex: string): DataView {
  const out = new Uint8Array(hex.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.substr(i * 2, 2), 16)
  return new DataView(out.buffer)
}

/** A mesh as Unity saves it; null for one that is empty, compressed or not made of triangles. */
export function savedShape(mesh: YamlMap): BufferGeometry | null {
  const vertices = asMap(mesh.m_VertexData)
  const count = asNumber(vertices.m_VertexCount)
  const channels = asList(vertices.m_Channels).map(asMap)
  const bytes = hexBytes(asText(vertices._typelessdata))
  if (!(count > 0) || count > LIMITS.vertices || !channels.length) return null

  // Each stream holds some of the channels, vertex after vertex, and begins at a multiple of 16.
  const strides: number[] = []
  const read = channels.map(c => {
    const size = asNumber(c.dimension) & 15
    const format = FORMATS[asNumber(c.format)]
    const stream = asNumber(c.stream)
    if (!size || !format || stream > 3) return null
    strides[stream] = Math.max(strides[stream] ?? 0, asNumber(c.offset) + ((size * format[0] + 3) & ~3))
    return { size, format, stream, offset: asNumber(c.offset) }
  })
  const starts: number[] = []
  let end = 0
  for (let s = 0; s < strides.length; s++) {
    starts[s] = end
    end = (end + (strides[s] ?? 0) * count + 15) & ~15
  }
  const channel = (index: number, size: number): Float32Array | null => {
    const c = read[index]
    if (!c || c.size < Math.min(size, 3)) return null
    const stride = strides[c.stream]!
    const start = starts[c.stream]! + c.offset
    if (start + stride * (count - 1) + c.size * c.format[0] > bytes.byteLength) return null
    const out = new Float32Array(count * size).fill(size === 4 ? 1 : 0)
    for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(size, c.size); k++) out[i * size + k] = c.format[1](bytes, start + i * stride + k * c.format[0])
    return out
  }
  // Tangents came to stand before the colours when there were more than eight.
  const many = channels.length > 8
  const position = channel(0, 3)
  if (!position) return null
  const normal = channel(1, 3)
  const color = channel(many ? 3 : 2, 4)
  const uv = channel(many ? 4 : 3, 2)
  for (const v of [position, normal]) if (v) for (let i = 0; i < v.length; i += 3) v[i] = -v[i]!

  const wide = asNumber(mesh.m_IndexFormat) === 1
  const raw = hexBytes(asText(mesh.m_IndexBuffer))
  const indices: number[] = []
  const geometry = new BufferGeometry()
  asList(mesh.m_SubMeshes).map(asMap).forEach((part, at) => {
    const start = indices.length
    const size = wide ? 4 : 2
    const first = asNumber(part.firstByte)
    const n = Math.min(asNumber(part.indexCount), Math.floor((raw.byteLength - first) / size))
    if (asNumber(part.topology) === 0) {
      for (let i = 0; i + 2 < n; i += 3) {
        const [a, b, c] = [0, 2, 1].map(k => asNumber(part.baseVertex) + (wide ? raw.getUint32(first + (i + k) * size, true) : raw.getUint16(first + (i + k) * size, true)))
        if (a! < count && b! < count && c! < count) indices.push(a!, b!, c!)
      }
    }
    geometry.addGroup(start, indices.length - start, at)
  })
  if (!indices.length) return null
  geometry.setIndex(indices)
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  if (normal) geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  if (color) geometry.setAttribute('color', new BufferAttribute(color, 4))
  if (uv) geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  return geometry
}
