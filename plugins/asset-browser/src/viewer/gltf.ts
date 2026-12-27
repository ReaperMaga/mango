/** What a glTF says of itself, checked before the loader makes anything of it: a model file is not trusted. Pure. */
import { damaged, LIMITS, tooLarge } from './formats.ts'

type Json = Record<string, any>

export interface GltfFile {
  json: Json
  /** The binary part of a .glb. */
  bin: Uint8Array<ArrayBuffer> | null
}

export function readGltf(buffer: ArrayBuffer): GltfFile {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const parse = (part: Uint8Array): Json => {
    let json: unknown
    try { json = JSON.parse(new TextDecoder().decode(part)) } catch { throw damaged() }
    if (!json || typeof json !== 'object') throw damaged()
    return json
  }
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return { json: parse(bytes), bin: null }
  let json: Json | null = null
  let bin: Uint8Array<ArrayBuffer> | null = null
  for (let at = 12; at + 8 <= buffer.byteLength;) {
    const length = view.getUint32(at, true)
    const type = view.getUint32(at + 4, true)
    const part = bytes.subarray(at + 8, at + 8 + length)
    if (type === 0x4e4f534a) json ??= parse(part)
    else if (type === 0x004e4942) bin ??= part
    at += 8 + length
  }
  if (!json) throw damaged()
  return { json, bin }
}

const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(e => e && typeof e === 'object') : [])
const count = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : 0)
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }

/** Refuses counts nothing real has, and node trees that never end. */
export function checkGltf(json: Json): void {
  let unpacked = 0
  const accessors = list(json.accessors)
  for (const a of accessors) unpacked += count(a.count) * (SIZES[a.type] ?? 1) * 4 * (a.bufferView === undefined || a.sparse ? 1 : 0)
  for (const v of list(json.bufferViews)) {
    const packed = v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression
    if (packed) unpacked += count(packed.count) * count(packed.byteStride)
  }
  let vertices = 0
  const seen = new Set<unknown>()
  for (const mesh of list(json.meshes)) {
    for (const part of list(mesh.primitives)) {
      const position = part.attributes?.POSITION
      if (!seen.has(position)) vertices += count(accessors[position]?.count)
      seen.add(position)
      if (part.indices !== undefined && count(accessors[part.indices]?.count) > LIMITS.vertices * 4) throw tooLarge()
    }
  }
  if (unpacked > LIMITS.unpacked || vertices > LIMITS.vertices) throw tooLarge()

  const nodes = Array.isArray(json.nodes) ? (json.nodes as Json[]) : []
  // Nodes under each, itself included; -1 while its own children are being counted.
  const under = new Int32Array(nodes.length)
  for (let root = 0; root < nodes.length; root++) {
    const stack: [node: number, next: number, sum: number][] = under[root] ? [] : [[root, 0, 1]]
    if (stack.length) under[root] = -1
    while (stack.length) {
      const top = stack.at(-1)!
      const children: unknown = nodes[top[0]]?.children
      const child: unknown = Array.isArray(children) ? children[top[1]++] : undefined
      if (child === undefined) {
        under[top[0]] = top[2]
        stack.pop()
        if (stack.length) stack.at(-1)![2] += top[2]
        if (top[2] > LIMITS.nodes) throw tooLarge()
        continue
      }
      if (typeof child !== 'number' || !nodes[child] || under[child] === -1) throw damaged()
      if (under[child]) top[2] += under[child]!
      else { under[child] = -1; stack.push([child, 0, 1]) }
    }
  }
}

/** A .glb again, after its JSON was changed. */
export function writeGlb({ json, bin }: GltfFile): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const pad = (n: number) => (4 - (n % 4)) % 4
  const jsonLength = text.length + pad(text.length)
  const binLength = bin ? bin.length + pad(bin.length) : 0
  const out = new Uint8Array(20 + jsonLength + (bin ? 8 + binLength : 0))
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  if (bin) {
    view.setUint32(20 + jsonLength, binLength, true)
    view.setUint32(24 + jsonLength, 0x004e4942, true)
    out.set(bin, 28 + jsonLength)
  }
  return out.buffer
}
