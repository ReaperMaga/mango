/**
 * Makes `.unitypackage` files as Unity's editor does: a gzipped tar with `<guid>/`, `<guid>/asset` (not for folders), `<guid>/asset.meta`,
 * `<guid>/pathname` (the path, and in older versions a second line `00`) and `<guid>/preview.png`. And ones it never would.
 */
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type { PackageInput } from '../plugins/asset-browser/src/unity/package.ts'

export const guidOf = (path: string) => createHash('md5').update(path).digest('hex')
/** One pixel. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

export interface Asset {
  path: string
  /** Null: a folder. */
  content: Buffer | string | null
  meta?: string | null
  preview?: Buffer
  guid?: string
}

export const metaOf = (path: string, folder = false) =>
  `fileFormatVersion: 2\nguid: ${guidOf(path)}\n${folder ? 'folderAsset: yes\nDefaultImporter:\n' : 'NativeFormatImporter:\n'}  externalObjects: {}\n  userData: \n  assetBundleName: \n`

export interface TarEntry { name: string; content?: Buffer; type?: string; size?: number; format?: 'ustar' | 'gnu' | 'pax'; badSum?: boolean }

function header(name: string, size: number, type: string, badSum = false, prefix = ''): Buffer {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, 'utf8')
  h.write('0000644\0', 100)
  h.write('0000000\0', 108)
  h.write('0000000\0', 116)
  if (size > 0o77777777777) {
    h.writeBigUInt64BE(BigInt(size), 128)
    h[124] = 0x80
  } else h.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  h.write('14371573010\0', 136)
  h.write('        ', 148)
  h.write(type, 156)
  h.write('ustar\0' + '00', 257)
  h.write(prefix, 345, 155)
  const sum = h.reduce((n, b) => n + b, badSum ? 1 : 0)
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return h
}
const padded = (b: Buffer) => Buffer.concat([b, Buffer.alloc((512 - b.length % 512) % 512)])

export function tar(entries: TarEntry[], end = true): Buffer {
  const out: Buffer[] = []
  for (const e of entries) {
    const content = e.content ?? Buffer.alloc(0)
    const type = e.type ?? '0'
    const long = Buffer.byteLength(e.name) > 100
    if (e.format === 'gnu' || (long && e.format !== 'pax')) out.push(header('././@LongLink', Buffer.byteLength(e.name) + 1, 'L'), padded(Buffer.from(`${e.name}\0`)))
    if (e.format === 'pax') {
      const line = (key: string, value: string) => {
        const body = Buffer.byteLength(` ${key}=${value}\n`)
        let n = body + String(body).length
        if (String(n).length + body !== n) n = String(n).length + body
        return `${n} ${key}=${value}\n`
      }
      const pax = Buffer.from(line('path', e.name) + line('size', String(content.length)))
      out.push(header('PaxHeader/x', pax.length, 'x'), padded(pax))
    }
    const plain = long || (e.format && e.format !== 'ustar') ? `cut/${guidOf(e.name).slice(0, 8)}` : e.name
    out.push(header(plain, e.size ?? (e.format === 'pax' ? 0 : content.length), type, e.badSum), padded(content))
  }
  if (end) out.push(Buffer.alloc(1024))
  return Buffer.concat(out)
}

export function entriesOf(assets: Asset[]): TarEntry[] {
  return assets.flatMap(({ path, content, meta, preview, guid = guidOf(path) }) => {
    const out: TarEntry[] = [{ name: `${guid}/`, type: '5' }]
    if (content !== null) out.push({ name: `${guid}/asset`, content: Buffer.from(content) })
    if (meta !== null) out.push({ name: `${guid}/asset.meta`, content: Buffer.from(meta ?? metaOf(path, content === null)) })
    out.push({ name: `${guid}/pathname`, content: Buffer.from(`${path}\n00`) })
    if (preview) out.push({ name: `${guid}/preview.png`, content: preview })
    return out
  })
}

export const packed = (assets: Asset[], level = 6) => gzipSync(tar(entriesOf(assets)), { level })

export function input(bytes: Uint8Array, name = 'Crates.unitypackage'): PackageInput & { asked: number } {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>])
  const it = { name, size: blob.size, asked: 0, slice: async (at: number, length: number) => { it.asked++; return blob.slice(at, at + length) } }
  return it
}

/** A short tone that fades. */
export function wav(seconds = 0.2): Buffer {
  const n = Math.floor(22050 * seconds)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / 8) * (1 - i / n)), 44 + i * 2)
  return b
}

const OBJ = `mtllib crate.mtl\no Crate\n${[[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(v => `v ${v.join(' ')}`).join('\n')}
vt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl Crate\n${['4 3 2 1', '5 6 7 8', '1 2 6 5', '2 3 7 6', '3 4 8 7', '4 1 5 8'].map(f => `f ${f.split(' ').map((v, i) => `${v}/${i + 1}`).join(' ')}`).join('\n')}\n`

/** A small package as an artist would export it: a textured model, its material and prefab, a sound, folders with their metas. */
export function crates(): Asset[] {
  const texture = 'Assets/Crates/Textures/crate.png'
  const material = 'Assets/Crates/Materials/Crate.mat'
  const model = 'Assets/Crates/Models/crate.obj'
  return [
    { path: 'Assets/Crates', content: null },
    { path: 'Assets/Crates/Models', content: null },
    { path: 'Assets/Crates/Textures', content: null },
    { path: 'Assets/Crates/Materials', content: null },
    { path: model, content: OBJ, preview: PNG },
    { path: 'Assets/Crates/Models/crate.mtl', content: 'newmtl Crate\nKd 1 1 1\nmap_Kd ../Textures/crate.png\n' },
    { path: texture, content: PNG, preview: PNG },
    { path: material, content: `%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!21 &2100000\nMaterial:\n  m_Name: Crate\n  m_TexEnvs:\n  - _MainTex:\n      m_Texture: {fileID: 2800000, guid: ${guidOf(texture)}, type: 3}\n`, preview: PNG },
    { path: 'Assets/Crates/Crate.prefab', content: `%YAML 1.1\n--- !u!1 &1\nGameObject:\n  m_Name: Crate\n--- !u!23 &2\nMeshRenderer:\n  m_Materials:\n  - {fileID: 2100000, guid: ${guidOf(material)}, type: 2}\n`, preview: PNG },
    { path: 'Assets/Crates/Sounds/hit.wav', content: wav() },
  ]
}
