import type { UploadFile } from '@asset-browser/data/source'

/** Files of the person's computer or phone: chosen in the browser's own dialog, or dropped. They are read piece by piece as they are sent. */

/** More than this at once is a mistake more often than not. The desktop takes as many. */
export const MOST = 20_000

export interface Found { files: UploadFile[]; more: boolean }

/** What systems leave in folders by themselves (`.DS_Store`), and all else that is hidden. */
const hidden = (name: string) => name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(name)

export function uploadOf(file: File, folder: string): UploadFile {
  return { name: file.name, folder, size: file.size, slice: async (at, length) => file.slice(at, at + length) }
}

/** The browser's dialog. Empty when nothing was chosen. */
export function pick(what: 'files' | 'folder'): Promise<Found> {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  if (what === 'folder') input.webkitdirectory = true
  // In the page while it is open: Safari forgets one that is not.
  input.hidden = true
  document.body.append(input)
  return new Promise((done) => {
    const end = (found: Found) => { input.remove(); done(found) }
    input.addEventListener('cancel', () => end({ files: [], more: false }), { once: true })
    input.addEventListener('change', () => {
      const files: UploadFile[] = []
      let more = false
      for (const f of input.files ?? []) {
        // `Props/Crates/crate.glb`, empty for files chosen one by one.
        const above = f.webkitRelativePath.split('/').slice(0, -1)
        if (what === 'folder' && [...above.slice(1), f.name].some(hidden)) continue
        if (files.length >= MOST) { more = true; break }
        files.push(uploadOf(f, above.join('/')))
      }
      end({ files, more })
    }, { once: true })
    input.click()
  })
}

/** What a drop holds. It has to be asked for in the event itself: afterwards the browser has forgotten it. */
export type Dropped = FileSystemEntry | File

export function droppedOf(data: DataTransfer): Dropped[] {
  const out: Dropped[] = []
  for (const item of data.items) {
    if (item.kind !== 'file') continue
    const one = item.webkitGetAsEntry?.() ?? item.getAsFile()
    if (one) out.push(one)
  }
  return out
}

/** Everything in it, folders all the way down. */
export async function readDropped(dropped: readonly Dropped[]): Promise<Found> {
  const files: UploadFile[] = []
  let more = false
  async function read(one: Dropped, folder: string, top: boolean): Promise<void> {
    if (more || (!top && hidden(one.name))) return
    if (one instanceof File) return void files.push(uploadOf(one, folder))
    if (one.isDirectory) {
      const reader = (one as FileSystemDirectoryEntry).createReader()
      const path = folder ? `${folder}/${one.name}` : one.name
      // It gives a hundred at a time, and none when there are no more.
      for (;;) {
        const some = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail))
        if (!some.length) return
        for (const e of some) await read(e, path, false)
        if (more) return
      }
    }
    if (files.length >= MOST) { more = true; return }
    files.push(uploadOf(await new Promise<File>((done, fail) => (one as FileSystemFileEntry).file(done, fail)), folder))
  }
  for (const one of dropped) await read(one, '', true)
  return { files, more }
}
