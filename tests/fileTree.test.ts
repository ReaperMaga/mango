/**
 * What the Files tree shows (app/utils/fileTree.ts). Plain Node:
 *
 *   node --test tests/fileTree.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { companionChange, excludedPathsOf, filesViewOf, layoutTree, siblingLookup, sortEntries, type FilesView, type TreeEntry, type TreeInput } from '../app/utils/fileTree.ts'
import type { FsEntry } from '../app/types/ipc.ts'

/** `name/` is a folder, `!name` is ignored by git. */
const listing = (dir: string, ...names: string[]) => {
  const entries: FsEntry[] = names.map((raw) => {
    const name = raw.replace(/^!/, '').replace(/\/$/, '')
    return { name, path: dir ? `${dir}/${name}` : name, isDir: raw.endsWith('/'), ignored: raw.startsWith('!') }
  })
  return { entries, error: null, truncated: false }
}

const layout = (dirs: TreeInput['dirs'], view: Partial<FilesView> = {}, more: Partial<TreeInput> = {}) =>
  layoutTree({ dirs, expanded: [], view: { ...filesViewOf(null), ...view }, marks: [], keep: null, ...more })
const shown = (out: ReturnType<typeof layoutTree>) => out.rows.map(r => (r.type === 'entry' ? r.label : `(${r.text})`))
const row = (out: ReturnType<typeof layoutTree>, key: string) => out.rows.find(r => r.key === key) as TreeEntry

const PROJECT = {
  '': listing('', '.github/', '!node_modules/', 'src/', '!.env', '.gitignore', 'README.md'),
  'node_modules': listing('node_modules', 'vue/'),
  'node_modules/vue': listing('node_modules/vue', 'index.js', 'package.json'),
  'src': listing('src', 'gen/', 'main.ts'),
  'src/gen': listing('src/gen', 'out.ts'),
}

test('without options everything shows, in the order it was read', () => {
  assert.deepEqual(shown(layout(PROJECT)), ['.github', 'node_modules', 'src', '.env', '.gitignore', 'README.md'])
})

test('stored options from any build are tolerated', () => {
  const defaults = { excluded: true, dotfiles: true, compact: false, sort: 'name', foldersFirst: true, follow: false, shown: [] }
  for (const junk of [undefined, null, 'x', 4, [], { sort: 'size', excluded: 'no', compact: 1 }]) assert.deepEqual(filesViewOf(junk), defaults)
  assert.equal(filesViewOf({ excluded: false }).excluded, false)
  assert.deepEqual(excludedPathsOf(['dist', 3, '', null]), ['dist'])
  assert.deepEqual(excludedPathsOf('dist'), [])
})

test('hiding excluded files hides what git ignores and what the user excluded, but keeps .env files', () => {
  const out = layout(PROJECT, { excluded: false }, { marks: ['src/gen'], expanded: ['src'] })
  assert.deepEqual(shown(out), ['.github', 'src', 'main.ts', '.env', '.gitignore', 'README.md'])
})

const ASSETS = {
  '': listing('', 'Assets/'),
  'Assets': listing('Assets', 'Art/', 'A.cs', 'A.cs.meta', 'Art.meta', 'Gone.cs.meta'),
  'Assets/Art': listing('Assets/Art'),
}
const hideMetas: TreeInput['hidden'] = (e, has) => e.name.endsWith('.meta') && has(e.name.slice(0, -5))

test('a plugin filter hides by siblings, and what was asked for by name still shows', () => {
  assert.deepEqual(shown(layout(ASSETS, {}, { expanded: ['Assets'], hidden: hideMetas })), ['Assets', 'Art', 'A.cs', 'Gone.cs.meta'])
  assert.ok(shown(layout(ASSETS, {}, { expanded: ['Assets'], hidden: hideMetas, keep: 'Assets/A.cs.meta' })).includes('A.cs.meta'))
  assert.deepEqual(filesViewOf({ shown: ['unity.meta', 3, ''] }).shown, ['unity.meta'])
})

test('a folder not read whole has no siblings to go by, so its files show', () => {
  const cut = { ...ASSETS, Assets: { ...ASSETS.Assets, truncated: true } }
  assert.equal(siblingLookup(cut)('Assets'), undefined)
  assert.ok(shown(layout(cut, {}, { expanded: ['Assets'], hidden: hideMetas })).includes('A.cs.meta'))
})

test('a hidden folder companion does not stop compact folders', () => {
  const one = { '': listing('', 'Assets/'), 'Assets': listing('Assets', 'Art/', 'Art.meta'), 'Assets/Art': listing('Assets/Art') }
  assert.deepEqual(shown(layout(one, { compact: true }, { hidden: hideMetas })), ['Assets/Art'])
})

test('a hidden companion lends its change, only where the row has none or it is a conflict', () => {
  const kinds = new Map([['A.cs.meta', 'modified'], ['B.cs.meta', 'conflict']])
  const none = new Set<string>()
  assert.deepEqual(companionChange(null, 'A.cs', ['.meta'], kinds, none), { kind: 'modified', suffix: '.meta' })
  assert.equal(companionChange('added', 'A.cs', ['.meta'], kinds, none), null)
  assert.deepEqual(companionChange('modified', 'B.cs', ['.meta'], kinds, none), { kind: 'conflict', suffix: '.meta' })
  assert.equal(companionChange(null, 'A.cs', ['.meta'], kinds, new Set(['A.cs.meta'])), null)
})

test('what is inside an excluded folder is excluded with it', () => {
  const out = layout(PROJECT, {}, { marks: ['src'], expanded: ['src', 'node_modules'] })
  assert.deepEqual([row(out, 'src').excluded, row(out, 'src').marked], [true, true])
  assert.deepEqual([row(out, 'src/main.ts').excluded, row(out, 'src/main.ts').marked], [true, false])
  assert.equal(row(out, 'node_modules/vue').excluded, true)
})

test('an exclusion is an exact path, not a prefix', () => {
  const out = layout({ '': listing('', 'dist/', 'dist-docs/', 'dist.txt') }, { excluded: false }, { marks: ['dist'] })
  assert.deepEqual(shown(out), ['dist-docs', 'dist.txt'])
})

test('dotfiles hide on their own', () => {
  assert.deepEqual(shown(layout(PROJECT, { dotfiles: false })), ['node_modules', 'src', 'README.md'])
})

test('only dotenv files stay visible among ignored ones, unless the user excluded them', () => {
  const dirs = {
    '': listing('', '!.env', '!.env.local', '!prod.env', '!env.local', '!LICENSE.env/', 'src/'),
    'src': listing('src', '!secret.env', 'main.ts'),
  }
  assert.deepEqual(shown(layout(dirs, { excluded: false }, { expanded: ['src'] })), ['.env', '.env.local', 'prod.env', 'src', 'secret.env', 'main.ts'])
  assert.deepEqual(shown(layout(dirs, { excluded: false }, { marks: ['.env.local'] })), ['.env', 'prod.env', 'src'])

  const excludedFolder = { '': listing('', '!config/'), 'config': listing('config', '.env') }
  assert.deepEqual(shown(layout(excludedFolder, { excluded: false }, { expanded: ['config'] })), ['(All files here are hidden)'])
})

test('a file asked for shows with the folders to it, and nothing else of what is hidden', () => {
  const out = layout(PROJECT, { excluded: false }, { keep: 'node_modules/vue/index.js', expanded: ['node_modules', 'node_modules/vue'] })
  assert.deepEqual(shown(out), ['.github', 'node_modules', 'vue', 'index.js', 'src', '.env', '.gitignore', 'README.md'])
})

test('a folder with everything hidden says so, an empty one says that', () => {
  const dirs = { '': listing('', 'a/', 'b/'), 'a': listing('a', '!x.log'), 'b': listing('b') }
  assert.deepEqual(shown(layout(dirs, { excluded: false }, { expanded: ['a', 'b'] })), ['a', '(All files here are hidden)', 'b', '(Empty folder)'])
  assert.deepEqual(shown(layout({ '': listing('', '!x') }, { excluded: false })), ['(All files here are hidden)'])
})

test('sorting by type, with and without folders on top', () => {
  const entries = listing('', 'lib.d/', 'Zed/', 'a.ts', 'B.md', 'c.ts', 'LICENSE', '.env').entries
  const names = (sort: 'name' | 'type', foldersFirst: boolean) => sortEntries(entries, { sort, foldersFirst }).map(e => e.name)
  assert.deepEqual(names('type', true), ['lib.d', 'Zed', '.env', 'LICENSE', 'B.md', 'a.ts', 'c.ts'])
  assert.deepEqual(names('name', false), ['.env', 'a.ts', 'B.md', 'c.ts', 'lib.d', 'LICENSE', 'Zed'])
  assert.equal(entries[0]!.name, 'lib.d', 'the listing itself is left as read')
})

test('single folders share a row, which opens as one', () => {
  const dirs = { '': listing('', 'src/'), 'src': listing('src', 'main/'), 'src/main': listing('src/main', 'java/'), 'src/main/java': listing('src/main/java', 'App.java') }
  const closed = layout(dirs, { compact: true })
  assert.deepEqual(shown(closed), ['src/main/java'])
  assert.deepEqual(row(closed, 'src').chain, ['src', 'src/main', 'src/main/java'])
  assert.equal(row(closed, 'src').entry.path, 'src/main/java')
  assert.deepEqual(closed.chained, row(closed, 'src').chain)

  const open = layout(dirs, { compact: true }, { expanded: ['src'] })
  assert.deepEqual(shown(open), ['src/main/java', 'App.java'])
  assert.equal(row(open, 'src/main/java/App.java').parent, 'src')
})

test('the end of a shared row is read when it is not known', () => {
  const out = layout({ '': listing('', 'src/'), 'src': listing('src', 'main/') }, { compact: true })
  assert.deepEqual(out.unread, ['src/main'])
  const reading = { '': listing('', 'src/'), 'src': listing('src', 'main/'), 'src/main': { entries: null, error: null, truncated: false } }
  assert.deepEqual(layout(reading, { compact: true }).unread, [])
})

test('shared rows count only what is shown, and stop before an excluded folder', () => {
  const dirs = { '': listing('', 'src/'), 'src': listing('src', '!cache/', 'main/') }
  assert.deepEqual(shown(layout(dirs, { compact: true })), ['src'])
  assert.deepEqual(shown(layout(dirs, { compact: true, excluded: false })), ['src/main'])

  const only = { '': listing('', 'src/'), 'src': listing('src', 'main/') }
  assert.deepEqual(shown(layout(only, { compact: true }, { marks: ['src/main'] })), ['src'])
  assert.deepEqual(shown(layout({ '': listing('', 'src/'), 'src': listing('src', '!out/') }, { compact: true })), ['src'])
})

test('a link back up cannot grow a row for ever', () => {
  const dirs: TreeInput['dirs'] = { '': listing('', 'a/') }
  let path = 'a'
  for (let i = 0; i < 100; i++) {
    dirs[path] = listing(path, 'a/')
    path += '/a'
  }
  assert.equal(row(layout(dirs, { compact: true }), 'a').chain.length, 20)
})
