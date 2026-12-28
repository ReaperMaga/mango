/** The paths a model writes for its textures: often from somebody else's Windows machine. Pure. */

/** As written, with `/` between folders and nothing around it. */
export function normalisePath(path: string): string {
  return path.replace(/\0[\s\S]*$/, '').trim().replace(/^["']+|["']+$/g, '').replaceAll('\\', '/').replace(/([^:/])\/{2,}/g, '$1/').replace(/^(?:\.\/)+/, '')
}

/** Asks for something on the network, which a model never gets. `file:` is only a path, and so is `unity:` (`unity/project.ts`). */
export const isRemote = (path: string) => /^(?!file:|unity:|[a-z]:)[a-z][a-z0-9+.-]*:|^\/\/[^/]+\.[^/]+\//i.test(path)

/** The forms to look a path up in, most literal first: percent signs may be encoding (glTF, Collada) or part of the name. */
export function candidates(path: string): string[] {
  const plain = normalisePath(path.replace(/^file:\/{0,2}(?=\/)/i, '').replace(/^\/(?=[a-z]:)/i, ''))
  const out = [plain]
  if (plain.includes('%')) {
    try { out.unshift(normalisePath(decodeURIComponent(plain))) } catch { /* not encoded */ }
  }
  return [...new Set(out)].filter(p => p && !isRemote(p))
}

const ascii = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0))

function find(bytes: Uint8Array, what: Uint8Array, from: number): number {
  for (let i = bytes.indexOf(what[0]!, from); i >= 0; i = bytes.indexOf(what[0]!, i + 1)) {
    let j = 1
    while (j < what.length && bytes[i + j] === what[j]) j++
    if (j === what.length) return i
  }
  return -1
}

/**
 * The texture paths in an FBX by their file name. three's loader keeps the name alone, and the folder is what tells
 * `wood/diffuse.png` from `metal/diffuse.png`; a name with two folders is left out for the same reason.
 */
export function fbxPaths(buffer: ArrayBuffer): Map<string, string> {
  const bytes = new Uint8Array(buffer)
  const key = ascii('RelativeFilename')
  const text = new TextDecoder()
  const seen = new Map<string, string | null>()
  for (let at = find(bytes, key, 0), n = 0; at >= 0 && n < 5000; at = find(bytes, key, at + key.length), n++) {
    const p = at + key.length
    let raw = ''
    if (bytes[p] === 0x53) { // binary: 'S', the length, the characters
      const length = bytes.length >= p + 5 ? new DataView(buffer).getUint32(p + 1, true) : 0
      if (length < 4096) raw = text.decode(bytes.subarray(p + 5, p + 5 + length))
    } else if (bytes[p] === 0x3a) {
      raw = /^:\s*"([^"\r\n]*)"/.exec(text.decode(bytes.subarray(p, p + 4096)))?.[1] ?? ''
    }
    const path = normalisePath(raw)
    const name = raw.split('\\').pop()!
    if (!path || !name) continue
    seen.set(name, seen.has(name) && seen.get(name) !== path ? null : path)
  }
  return new Map([...seen].filter((e): e is [string, string] => e[1] !== null))
}
