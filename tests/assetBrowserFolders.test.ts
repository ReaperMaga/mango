import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Entry } from '../plugins/asset-browser/src/model.ts'
import { findTargets, placeOf, targetsFor } from '../plugins/asset-browser/src/shell/folders.ts'
import { pastedFiles } from '../plugins/asset-browser/src/shell/paste.ts'
import { Contents } from '../plugins/asset-browser/src/store/contents.ts'

const entry = (id: string, parent: string | null, name: string, kind: Entry['kind'] = 'folder'): Entry =>
  ({ id, parent, name, kind, size: 0, version: '1', at: 0, by: null, look: 'none', info: null }) as Entry

function contents() {
  const c = new Contents()
  c.replace([
    entry('t', null, 'Textures'), entry('p', null, 'Props'), entry('c', 'p', 'Crates'), entry('w', 'c', 'Wood'), entry('pt', 'p', 'textures'),
    entry('f', 'c', 'crate.glb', 'file'),
  ], 1, false)
  return c
}

test('the folders something can go to, as a tree and without what is moved', () => {
  const c = contents()
  const all = targetsFor(c, [c.entry('f')!], 'Game')
  assert.deepEqual(all.map(t => [t.id, t.depth, t.path]), [
    [null, 0, ''], ['p', 1, ''], ['c', 2, 'Props'], ['w', 3, 'Props/Crates'], ['pt', 2, 'Props'], ['t', 1, ''],
  ])
  assert.deepEqual(targetsFor(c, [c.entry('c')!], 'Game').map(t => t.id), [null, 'p', 'pt', 't'], 'a folder never goes into itself')
  assert.equal(placeOf([c.entry('f')!, c.entry('w')!]), 'c')
  assert.equal(placeOf([c.entry('f')!, c.entry('p')!]), undefined)
})

test('finding one by its name, or with the ones above it', () => {
  const all = targetsFor(contents(), [], 'Game')
  assert.deepEqual(findTargets(all, 'textures').map(t => t.id), ['pt', 't'])
  assert.deepEqual(findTargets(all, 'props/tex').map(t => t.id), ['pt'])
  assert.deepEqual(findTargets(all, 'props').map(t => t.id), ['p'], 'not all that is in it')
  assert.equal(findTargets(all, ' ').length, all.length)
})

test('pasted files keep their names, a copied picture gets one, and a folder is told', async () => {
  const item = (file: File | null, dir = false) => ({ kind: file || dir ? 'file' : 'string', getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: dir }) })
  const paste = (...items: unknown[]) => pastedFiles({ items } as unknown as DataTransfer, new Date(2026, 11, 27, 9, 5, 3))
  const png = new File(['1234'], 'image.png')
  const one = paste(item(null), item(png))
  assert.deepEqual([one.files.map(f => [f.name, f.size]), one.folders], [[['Pasted 2026-12-27 09.05.03.png', 4]], false])
  assert.equal(await (await one.files[0]!.slice(1, 2)).text(), '23')
  assert.deepEqual(paste(item(png), item(new File([''], 'a.wav'))).files.map(f => f.name), ['image.png', 'a.wav'])
  assert.deepEqual(paste(item(null, true)), { files: [], folders: true })
})
