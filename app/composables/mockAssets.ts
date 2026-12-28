import type { AssetFile, AssetFolder } from '~/types/ipc'

/**
 * The browser preview's collections on this computer (`assets_*`, `src-tauri/src/assets.rs`), in memory: "Kitbash" with files
 * that open, and "Stress test" with 5000 pictures to scroll through. Their contents are made in `utils/demoAssets.ts` when
 * first needed. Files picked or dropped in the browser get made-up paths here, so the commands that take a path work on them.
 */

type Emit = (event: string, payload: unknown) => void
type Look = { info: Record<string, unknown>; thumb: Uint8Array | null }
interface Item { dir: boolean; size: number; modifiedMs: number; bytes: () => Uint8Array | Promise<Uint8Array>; look: Look | null }
interface Kept { folder: AssetFolder; items: Map<string, Item> }

const HOME = '/home/you'
const DAY = 86_400_000
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const base = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const noBytes = () => new Uint8Array()

let made: Promise<Map<string, Kept>> | null = null
let ids = 0
const cancelled = new Set<string>()
/** What `assets_write` got so far. */
const writing = new Map<string, Uint8Array[]>()
const running = new Set<string>()
/** What was saved "to the disk", so a second time finds the name taken. */
const saved = new Set<string>()

const folderItem = (modifiedMs: number): Item => ({ dir: true, size: 0, modifiedMs, bytes: noBytes, look: null })
const fileItem = (size: number, modifiedMs: number, bytes: Item['bytes']): Item => ({ dir: false, size, modifiedMs, bytes, look: null })

function put(items: Map<string, Item>, path: string, item: Item) {
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/')
    if (!items.has(dir)) items.set(dir, folderItem(item.modifiedMs))
  }
  items.set(path, item)
}

async function make(): Promise<Map<string, Kept>> {
  const { kitbash, stressPicture, STRESS_BYTES } = await import('~/utils/demoAssets')
  const now = Math.floor(Date.now() / 1000) * 1000
  const kit = new Map<string, Item>()
  let n = 0
  for (const [path, bytes] of kitbash()) put(kit, path, fileItem(bytes.length, now - (++n * 7 % 40) * DAY / 3, () => bytes))
  const stress = new Map<string, Item>()
  for (let i = 0; i < 5000; i++) {
    put(stress, `Set ${String(Math.floor(i / 500) + 1).padStart(2, '0')}/tile_${String(i).padStart(4, '0')}.png`, fileItem(STRESS_BYTES, now - i * 60_000, () => stressPicture(i)))
  }
  const folder = (id: string, name: string, dir: string): AssetFolder => ({ id, name, dir, managed: false, missing: false })
  return new Map([
    ['kitbash', { folder: folder('kitbash', 'Kitbash', `${HOME}/Assets/Kitbash`), items: kit }],
    ['stress', { folder: folder('stress', 'Stress test', `${HOME}/Assets/Stress test`), items: stress }],
  ])
}

/* ---------------------------------------------------------------- files of the browser */

const outside = new Map<string, File>()
let picks = 0
/** A folder of its own for each pick: two files of one name are two files. */
const newPlace = () => `${HOME}/Downloads/preview-${++picks}`

async function dropped(entry: FileSystemEntry, at: string): Promise<void> {
  const path = `${at}/${entry.name}`
  if (entry.isFile) {
    outside.set(path, await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)))
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    // It hands them out about a hundred at a time.
    const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
    if (!some.length) return
    for (const e of some) await dropped(e, path)
  }
}

export const mockOutside = {
  /** The browser's own dialog. Their paths, or the chosen folder's; empty when cancelled. */
  pick(folder: boolean): Promise<string[]> {
    const input = document.createElement('input')
    input.type = 'file'
    if (folder) input.webkitdirectory = true
    else input.multiple = true
    return new Promise((done) => {
      input.addEventListener('cancel', () => done([]))
      input.addEventListener('change', () => {
        const place = newPlace()
        const tops = new Set<string>()
        for (const f of input.files ?? []) {
          const rel = f.webkitRelativePath || f.name
          outside.set(`${place}/${rel}`, f)
          tops.add(`${place}/${rel.split('/')[0]}`)
        }
        done([...tops])
      })
      input.click()
    })
  },
  /** What was dropped. Call it in the event itself: the browser empties `data` right after. */
  async dropped(data: DataTransfer): Promise<string[]> {
    const place = newPlace()
    // A file a script made (a test) has no entry.
    const items = [...data.items].filter(i => i.kind === 'file').map(i => ({ entry: i.webkitGetAsEntry(), file: i.getAsFile() }))
    const paths = await Promise.all(items.map(async ({ entry, file }) => {
      if (entry) await dropped(entry, place)
      else if (file) outside.set(`${place}/${file.name}`, file)
      return `${place}/${entry?.name ?? file?.name}`
    }))
    return paths
  },
}

/** Every file at `top` or below, as `assets_outside` lists them. */
function outsideAt(top: string) {
  return [...outside].filter(([path]) => path === top || path.startsWith(`${top}/`)).map(([path, file]) => {
    const rel = path.slice(parent(top).length + 1)
    return { path, name: base(path), folder: parent(rel), size: file.size }
  }).filter(f => !f.path.slice(top.length).split('/').some(p => p.startsWith('.')))
}

/* ---------------------------------------------------------------- the commands */

function checked(path: string): string {
  if (!path || path.split('/').some(p => !p || p === '.' || p === '..')) throw new Error(`"${path}" is not a path in the collection.`)
  if (path.split('/').some(p => p.startsWith('.'))) throw new Error(`${path}: names that begin with a dot are hidden, and not part of a collection.`)
  return path
}
const taken = (path: string) => new Error(`exists: There is already something called ${path} there.`)

/** Plays a copy of `total` bytes. */
async function play(jobId: string, total: number, emit: Emit) {
  running.add(jobId)
  try {
    const steps = Math.min(12, 1 + Math.ceil(total / 200_000))
    for (let i = 1; i <= steps; i++) {
      await wait(80)
      if (cancelled.has(jobId)) throw new Error('Cancelled.')
      emit('assets://progress', { jobId, done: Math.round(total * i / steps), total })
    }
  } finally {
    running.delete(jobId)
    cancelled.delete(jobId)
  }
}

function pack(rows: { path: string; modifiedMs: number; thumb: Uint8Array }[]): ArrayBuffer {
  const heads = rows.map(r => ({ r, head: new TextEncoder().encode(JSON.stringify({ id: r.path, version: String(r.modifiedMs), type: kindOf(r.thumb), size: r.thumb.length })) }))
  const out = new Uint8Array(heads.reduce((n, { r, head }) => n + 4 + head.length + r.thumb.length, 0))
  let at = 0
  for (const { r, head } of heads) {
    new DataView(out.buffer).setUint32(at, head.length)
    out.set(head, at + 4)
    out.set(r.thumb, at + 4 + head.length)
    at += 4 + head.length + r.thumb.length
  }
  return out.buffer
}
const kindOf = (b: Uint8Array) => (b[0] === 0x89 ? 'image/png' : b[0] === 0xFF ? 'image/jpeg' : 'image/webp')

export async function mockAssets(cmd: string, args: any, emit: Emit): Promise<unknown> {
  if (cmd === 'assets_cancel') {
    if (running.has(args.jobId)) cancelled.add(args.jobId)
    writing.delete(args.jobId)
    return
  }
  const all = await (made ??= make())
  const of = (id: string): Kept => {
    const c = all.get(id)
    if (!c) throw new Error('This collection is no longer on the list.')
    return c
  }
  const at = (c: Kept, path: string): Item => {
    const item = c.items.get(checked(path))
    if (!item) throw new Error(`${path} no longer exists.`)
    return item
  }
  const shown = (path: string, i: Item): AssetFile => ({ path, dir: i.dir, size: i.size, modifiedMs: i.modifiedMs, look: i.look && { info: i.look.info, thumb: !!i.look.thumb } })
  const save = async (jobId: string, total: number, to: string, name: string, replace: boolean) => {
    const path = `${to.replace(/\/+$/, '')}/${name}`
    if (!replace && saved.has(path)) return 'exists'
    await play(jobId, total, emit)
    saved.add(path)
    return 'saved'
  }

  switch (cmd) {
    case 'assets_folders': await wait(80); return [...all.values()].map(c => ({ ...c.folder }))
    case 'assets_folder_add': {
      await wait(150)
      const name = String(args.name).trim()
      if (!name) throw new Error('Give the collection a name.')
      const same = args.dir && [...all.values()].find(c => c.folder.dir === args.dir)
      if (same) return { ...same.folder }
      const id = `mock-${++ids}`
      const items = new Map<string, Item>()
      // A folder picked in the browser: its files are what is in it.
      if (args.dir) for (const f of outsideAt(args.dir)) put(items, f.path.slice(args.dir.length + 1), pickedItem(f.path))
      const folder: AssetFolder = { id, name, dir: args.dir ?? `${HOME}/.local/share/dev.mango.app/assets/${name.replace(/[/\\:*?"<>|]/g, '-')}`, managed: !args.dir, missing: false }
      all.set(id, { folder, items })
      return { ...folder }
    }
    case 'assets_folder_rename': {
      const c = of(args.id)
      if (!String(args.name).trim()) throw new Error('Give the collection a name.')
      c.folder.name = String(args.name).trim()
      return { ...c.folder }
    }
    case 'assets_folder_remove': await wait(150); all.delete(args.id); return
    case 'assets_list': {
      const c = of(args.id)
      await wait(80 + c.items.size / 40)
      return { files: [...c.items].map(([path, i]) => shown(path, i)), more: false }
    }
    case 'assets_make_folder': {
      const { items } = of(args.id)
      checked(args.path)
      const parts = String(args.path).split('/').map((_, i, p) => p.slice(0, i + 1).join('/'))
      for (const dir of parts) if (items.get(dir)?.dir === false) throw taken(dir)
      for (const dir of parts) if (!items.has(dir)) items.set(dir, folderItem(Date.now()))
      return
    }
    case 'assets_move': {
      await wait(120)
      const c = of(args.id)
      // On a copy, so a refused one leaves all as it was.
      const items = new Map(c.items)
      for (const { from, to } of args.moves as { from: string; to: string }[]) {
        if (!items.has(checked(from))) throw new Error(`${from} no longer exists.`)
        if (from === checked(to)) continue
        if (`${to}/`.startsWith(`${from}/`)) throw new Error(`${from} can't be moved into itself.`)
        if (items.has(to)) throw taken(to)
        if (parent(to) && !items.get(parent(to))?.dir) throw new Error(`${parent(to)} no longer exists.`)
        for (const [path, item] of [...items]) {
          if (path !== from && !path.startsWith(`${from}/`)) continue
          items.delete(path)
          items.set(to + path.slice(from.length), item)
        }
      }
      c.items = items
      return
    }
    case 'assets_delete': {
      await wait(150)
      const { items } = of(args.id)
      for (const top of args.paths as string[]) {
        checked(top)
        for (const path of [...items.keys()]) if (path === top || path.startsWith(`${top}/`)) items.delete(path)
      }
      return
    }
    case 'assets_copy_in': {
      const { items } = of(args.id)
      const there = items.get(checked(args.path))
      if (there && (!args.replace || there.dir)) throw taken(args.path)
      if (!outside.has(args.source)) throw new Error('The browser preview only has files picked or dropped in it.')
      await play(args.jobId, outside.get(args.source)!.size, emit)
      const item = { ...pickedItem(args.source), modifiedMs: Date.now() }
      put(items, args.path, item)
      return shown(args.path, item)
    }
    case 'assets_write': {
      const packed = args as Uint8Array
      const from = 4 + new DataView(packed.buffer, packed.byteOffset).getUint32(0)
      const { jobId, id, path, replace, at: start, last } = JSON.parse(new TextDecoder().decode(packed.subarray(4, from)))
      const { items } = of(id)
      const there = items.get(checked(path))
      if (there && (!replace || there.dir)) throw taken(path)
      const parts = start ? writing.get(jobId) : []
      if (!parts || parts.reduce((n, p) => n + p.length, 0) !== start) throw new Error(`${path} is no longer being written.`)
      parts.push(packed.slice(from))
      await wait(4)
      if (!last) {
        writing.set(jobId, parts)
        return null
      }
      writing.delete(jobId)
      const all = new Blob(parts as BlobPart[])
      const item = fileItem(all.size, Date.now(), async () => new Uint8Array(await all.arrayBuffer()))
      put(items, path, item)
      return shown(path, item)
    }
    case 'assets_save': return save(args.jobId, at(of(args.id), args.path).size, args.to, args.name, args.replace)
    case 'mango_cloud_asset_save': return save(args.jobId, 1_500_000, args.to, args.name, args.replace)
    case 'assets_read': {
      const item = at(of(args.id), args.path)
      if (item.dir) throw new Error(`${args.path} is not a file.`)
      const bytes = await item.bytes()
      await wait(20 + Math.min(300, args.length / 100_000))
      return bytes.slice(args.at, args.at + args.length).buffer
    }
    case 'assets_look_put': {
      const item = of(args.id).items.get(args.path)
      if (item && item.size === args.size && item.modifiedMs === args.modifiedMs) {
        item.look = { info: args.info, thumb: args.thumb === null ? null : Uint8Array.from(atob(args.thumb), c => c.charCodeAt(0)) }
      }
      return
    }
    case 'assets_thumbs': {
      const { items } = of(args.id)
      if (args.paths.length > 64) throw new Error('At most 64 thumbnails can be read at once.')
      await wait(40)
      return pack((args.paths as string[]).flatMap((path) => {
        const i = items.get(path)
        return i?.look?.thumb ? [{ path, modifiedMs: i.modifiedMs, thumb: i.look.thumb }] : []
      }))
    }
    case 'assets_guids': {
      if (args.guids.length > 500) throw new Error('At most 500 files can be looked up at once.')
      const wanted = new Set<string>(args.guids)
      const found: Record<string, string[]> = {}
      for (const [path, item] of of(args.id).items) {
        if (item.dir || !/\.meta$/i.test(path)) continue
        const guid = /^guid: *([0-9a-f]{32})/m.exec(new TextDecoder().decode(await item.bytes()))?.[1]
        if (guid && wanted.has(guid)) (found[guid] ??= []).push(path)
      }
      return found
    }
    case 'assets_reveal': throw new Error('The browser preview has no file manager to show this in.')
    case 'assets_outside': {
      const files = (args.paths as string[]).flatMap(outsideAt)
      return { files: files.slice(0, 20_000), more: files.length > 20_000 }
    }
    case 'assets_outside_read': {
      const file = outside.get(args.path)
      if (!file) throw new Error(`${args.path} no longer exists.`)
      return file.slice(args.at, args.at + args.length).arrayBuffer()
    }
  }
  throw new Error(`The preview has no ${cmd}.`)
}

function pickedItem(path: string): Item {
  const file = outside.get(path)!
  return fileItem(file.size, file.lastModified, async () => new Uint8Array(await file.arrayBuffer()))
}
