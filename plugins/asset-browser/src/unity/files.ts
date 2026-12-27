/** Files chosen in a package as files to upload. Nothing is unpacked before they are sent. */

import { META } from '../store/companions.ts'
import type { UploadFile } from '../data/source.ts'
import { safePath } from './names.ts'
import type { PackageFile, PackageInput, PackageListing, Part } from './package.ts'
import { Unpacker } from './unpack.ts'

/** What more than one thing at the top goes into: a folder called like the package. Empty when they need none. */
export function wrapperOf(name: string, chosen: Iterable<PackageFile>): string {
  const tops = new Set<string>()
  for (const f of chosen) {
    tops.add((f.folder ? f.folder.split('/', 1)[0]! : `${f.name}/`).toLowerCase())
    if (tops.size > 1) return safePath(`x/${name.replace(/\.unitypackage$/i, '').replaceAll('/', '-')}`).path.slice(2) || 'Package'
  }
  return ''
}

/**
 * `folder`: where in the target they go, besides the wrapper. The files come in the order of the package, each `.meta` and those of
 * the folders with them. `close` it when none of them were taken; otherwise it ends with the last one that is let go.
 */
export function unpackFiles(input: PackageInput, listing: PackageListing, chosen: readonly PackageFile[], folder = ''): { files: UploadFile[]; unpacker: Unpacker } {
  const root = [folder, wrapperOf(input.name, chosen)].filter(Boolean).join('/')
  const at = (path: string) => [root, path].filter(Boolean).join('/')
  const out: { name: string; folder: string; part: Part }[] = []
  const above = new Set<string>()
  for (const f of chosen) {
    out.push({ name: f.name, folder: at(f.folder), part: f })
    if (f.meta) out.push({ name: f.name + META, folder: at(f.folder), part: f.meta })
    for (let path = f.folder; path && !above.has(path); path = path.slice(0, Math.max(0, path.lastIndexOf('/')))) above.add(path)
  }
  for (const path of above) {
    const part = listing.folders.get(path)
    const cut = path.lastIndexOf('/')
    if (part) out.push({ name: path.slice(cut + 1) + META, folder: at(path.slice(0, Math.max(0, cut))), part })
  }
  out.sort((a, b) => a.part.index - b.part.index)
  const unpacker = new Unpacker(input, out.map(f => f.part))
  const files = out.map(({ name, folder: to, part }): UploadFile => ({
    name,
    folder: to,
    size: part.size,
    inTurn: true,
    slice: (from, length) => unpacker.read(part, from, length),
    release: () => unpacker.release(part),
  }))
  return { files, unpacker }
}
