import { numbered } from '@asset-browser/data/paths'
import { SourceError, type AssetSource, type Transfer } from '@asset-browser/data/source'
import type { SaveFile } from '@asset-browser/host'
import type { Collection } from '@asset-browser/model'
import { zipWriter } from './zip'

/**
 * Files into the browser's downloads. One is downloaded as itself. Several become one zip: a browser stops a page that starts many
 * downloads, and a download has no folder. The zip is made here, one file after another. Its parts are blobs, which a browser puts on
 * the disk when they are many; one that is really large is written straight to a file, where the browser can do that.
 */

/** From here on a file is the browser's own download: it goes to the disk as it comes. Smaller ones say here why they failed. */
const LARGE = 32 * 1024 * 1024
const LARGE_ZIP = 512 * 1024 * 1024

interface FilePicker { showSaveFilePicker?(of: { suggestedName: string }): Promise<FileSystemFileHandle> }

function hand(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
}
function handBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  hand(url, name)
  // The browser has begun to read it by then; how long it takes it does not say.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Each path once: what a search found may have the same name in several folders. */
function paths(files: readonly SaveFile[]): string[] {
  const taken = new Set<string>()
  const names = new Map<string, string>()
  return files.map(({ entry, folder, metaOf }) => {
    const at = folder ? `${folder}/` : ''
    // Unity finds it by the name of what it is of.
    const owner = metaOf === undefined ? undefined : names.get(metaOf)
    let path = owner === undefined ? at + entry.name : `${owner}.meta`
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = at + numbered(entry.name, n)
    taken.add(path.toLowerCase())
    names.set(entry.id, path)
    return path
  })
}

export async function save(source: AssetSource, collection: Collection, files: SaveFile[], t: Transfer = {}): Promise<void> {
  const [first] = files
  if (!first) return
  if (files.filter(f => f.metaOf === undefined).length === 1) {
    const { entry } = first
    if (entry.size < LARGE) return handBlob(await source.read(collection.id, entry, t), entry.name)
    // The first byte says whether it is there at all.
    await source.part(collection.id, entry, 0, 1, t.signal)
    return hand(`/api/assets/files/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.version)}`, entry.name)
  }

  const total = files.reduce((n, f) => n + f.entry.size, 0)
  const tops = new Set(files.map(f => f.folder.split('/')[0]))
  const [top] = tops
  const name = `${(tops.size === 1 && top) || collection.name}.zip`
  const ask = (window as FilePicker).showSaveFilePicker
  let out: FileSystemWritableFileStream | null = null
  if (total > LARGE_ZIP && ask) {
    try {
      out = await (await ask.call(window, { suggestedName: name })).createWritable()
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw new SourceError('cancelled', '')
      // Not allowed here: as a download then.
    }
  }
  const parts: BlobPart[] = []
  const zip = zipWriter(part => out ? out.write(part) : void parts.push(part))
  try {
    const at = paths(files)
    let before = 0
    for (const [i, { entry }] of files.entries()) {
      const blob = await source.read(collection.id, entry, { signal: t.signal, progress: done => t.progress?.(before + done, total) })
      await zip.add({ path: at[i]!, at: entry.updatedAt, blob })
      before += entry.size
      t.progress?.(before, total)
      if (t.signal?.aborted) throw new SourceError('cancelled', '')
    }
    await zip.end()
    if (out) await out.close()
    else handBlob(new Blob(parts, { type: 'application/zip' }), name)
  } catch (e) {
    await out?.abort().catch(() => {})
    throw e
  }
}
