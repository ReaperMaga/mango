/**
 * How prefabs name what is in a model. Unity makes an id for each object it finds in an FBX: since 2019 a hash (xxHash64) of its kind
 * and name, so nobody can say from the id what it means, only make the ids of all there is and compare. Pure.
 */

const ALL = (1n << 64n) - 1n
const A = 0x9E3779B185EBCA87n
const B = 0xC2B2AE3D27D4EB4Fn
const C = 0x165667B19E3779F9n
const D = 0x85EBCA77C2B2AE63n
const E = 0x27D4EB2F165667C5n
const turn = (x: bigint, by: bigint) => ((x << by) | (x >> (64n - by))) & ALL
const mix = (sum: bigint, input: bigint) => (turn((sum + input * B) & ALL, 31n) * A) & ALL

export function xxHash64(bytes: Uint8Array): bigint {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const n = bytes.length
  let p = 0
  let h: bigint
  if (n >= 32) {
    const lanes = [(A + B) & ALL, B, 0n, ALL - A + 1n]
    for (; p <= n - 32; p += 32) for (let i = 0; i < 4; i++) lanes[i] = mix(lanes[i]!, view.getBigUint64(p + i * 8, true))
    h = (turn(lanes[0]!, 1n) + turn(lanes[1]!, 7n) + turn(lanes[2]!, 12n) + turn(lanes[3]!, 18n)) & ALL
    for (const lane of lanes) h = ((h ^ mix(0n, lane)) * A + D) & ALL
  } else h = E
  h = (h + BigInt(n)) & ALL
  for (; p + 8 <= n; p += 8) h = (turn(h ^ mix(0n, view.getBigUint64(p, true)), 27n) * A + D) & ALL
  if (p + 4 <= n) {
    h = (turn(h ^ ((BigInt(view.getUint32(p, true)) * A) & ALL), 23n) * B + C) & ALL
    p += 4
  }
  for (; p < n; p++) h = (turn(h ^ ((BigInt(bytes[p]!) * E) & ALL), 11n) * A) & ALL
  h = ((h ^ (h >> 33n)) * B) & ALL
  h = ((h ^ (h >> 29n)) * C) & ALL
  return h ^ (h >> 32n)
}

const utf8 = new TextEncoder()
/** The id of the `nth` object of this kind and name. */
export const hashedId = (type: string, name: string, nth = 0): string =>
  String(BigInt.asIntN(64, xxHash64(utf8.encode(`Type:${type}->${name}${nth}`))))

/** What a model as a whole is called there. Its one node at the top, if it has only one, is this too. */
export const ROOT = '//RootNode'
export const ROOT_PATH = '//RootNode/root'

/** The id that an object of a prefab has in another one, where it is placed as `instance`. */
export const throughInstance = (instance: string, id: string): string => String((BigInt(instance) ^ BigInt(id)) & 0x7FFF_FFFF_FFFF_FFFFn)

/** Unity's class numbers for what a model has objects of. */
export const CLASSES: Record<number, string> = { 1: 'GameObject', 4: 'Transform', 23: 'MeshRenderer', 33: 'MeshFilter', 43: 'Mesh', 95: 'Animator', 137: 'SkinnedMeshRenderer' }
