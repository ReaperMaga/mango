/**
 * Searching the plugin catalog (app/utils/pluginCatalog.ts). Plain Node:
 *
 *   node --test tests/pluginCatalog.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogTags, filterCatalog, mergeCatalog, originRepo, repoOrigin, scoreEntry } from '../app/utils/pluginCatalog.ts'
import type { PluginCatalogEntry, PluginRepoListing } from '../app/types/ipc.ts'

const entry = (id: string, name: string, extra: Partial<PluginCatalogEntry> = {}): PluginCatalogEntry => ({
  id, name, description: '', author: 'Mango', version: '1.0.0', tags: [], official: true,
  source: { url: 'https://github.com/ReaperMaga/mango', ref: null, subpath: `plugins/${id}` }, ...extra,
})

const list = [
  entry('focus-timer', 'Focus timer', { description: 'A pomodoro clock in the titlebar.', tags: ['productivity', 'Timer'] }),
  entry('git-stats', 'Git stats', { description: 'Commit counts.', tags: ['git'], official: false, author: 'Renée' }),
  entry('dusk', 'Dusk theme', { description: 'A warm colour scheme.', tags: ['theme'] }),
]
const none = () => false

test('every word must match, accents and case ignored', () => {
  assert.deepEqual(filterCatalog(list, { text: 'pomodoro', origin: 'all', state: 'any', tag: null }, none).map(e => e.id), ['focus-timer'])
  assert.deepEqual(filterCatalog(list, { text: 'RENEE', origin: 'all', state: 'any', tag: null }, none).map(e => e.id), ['git-stats'])
  assert.deepEqual(filterCatalog(list, { text: 'git pomodoro', origin: 'all', state: 'any', tag: null }, none), [])
})

test('letters in order still find a name', () => {
  assert.ok(scoreEntry(list[0]!, 'fcstmr') > 0)
  assert.equal(scoreEntry(list[0]!, 'zz'), 0)
})

test('name matches rank above description matches', () => {
  const two = [entry('a', 'Alpha', { description: 'works with git' }), entry('b', 'Git tools')]
  assert.deepEqual(filterCatalog(two, { text: 'git', origin: 'all', state: 'any', tag: null }, none).map(e => e.id), ['b', 'a'])
})

test('origin, state and tag filters', () => {
  assert.deepEqual(filterCatalog(list, { text: '', origin: 'community', state: 'any', tag: null }, none).map(e => e.id), ['git-stats'])
  assert.deepEqual(filterCatalog(list, { text: '', origin: 'official', state: 'any', tag: 'timer' }, none).map(e => e.id), ['focus-timer'])
  const installed = (id: string) => id === 'dusk'
  assert.deepEqual(filterCatalog(list, { text: '', origin: 'all', state: 'installed', tag: null }, installed).map(e => e.id), ['dusk'])
  assert.equal(filterCatalog(list, { text: '', origin: 'all', state: 'available', tag: null }, installed).length, 2)
})

test('tags: lower case, most used first', () => {
  const more = [...list, entry('x', 'X', { tags: ['git'] })]
  assert.deepEqual(catalogTags(more), ['git', 'productivity', 'theme', 'timer'])
})

const listing = (id: string, entries: PluginCatalogEntry[], extra: Partial<PluginRepoListing> = {}): PluginRepoListing => ({
  repo: { id, url: `https://github.com/acme/${id}`, ref: null, subpath: null, addedAt: 1 },
  entries, commit: 'abc', scannedAt: 1, error: null, ...extra,
})

test('merge: the catalog first, then repositories in order, one card per id', () => {
  const one = listing('one', [
    entry('dusk', 'Dusk copy', { official: true }),
    entry('notes', 'Notes', { official: true }),
  ])
  const two = listing('two', [entry('notes', 'Other notes'), entry('lint', 'Lint')])
  const merged = mergeCatalog(list, [one, two])
  assert.deepEqual(merged.map(e => e.id), ['focus-timer', 'git-stats', 'dusk', 'notes', 'lint'])
  // The catalog's own entry wins over a repository's with the same id.
  assert.equal(merged.find(e => e.id === 'dusk')!.name, 'Dusk theme')
  assert.equal(merged.find(e => e.id === 'dusk')!.repo, undefined)
  // The earlier repository wins, and repository entries are never official.
  const notes = merged.find(e => e.id === 'notes')!
  assert.equal(notes.name, 'Notes')
  assert.equal(notes.repo, 'one')
  assert.equal(notes.official, false)
  assert.equal(merged.find(e => e.id === 'lint')!.repo, 'two')
})

test('merge: hidden ids are left out everywhere, and do not shadow later ones', () => {
  const repo = listing('one', [entry('built-in', 'Built in'), entry('lint', 'Lint')])
  const merged = mergeCatalog([entry('built-in', 'Built in')], [repo], id => id === 'built-in')
  assert.deepEqual(merged.map(e => e.id), ['lint'])
})

test('origin: one repository, and community holds every repository', () => {
  const merged = mergeCatalog(list, [listing('one', [entry('notes', 'Notes')]), listing('two', [entry('lint', 'Lint')])])
  const q = (origin: ReturnType<typeof repoOrigin>) => filterCatalog(merged, { text: '', origin, state: 'any', tag: null }, none).map(e => e.id)
  assert.deepEqual(q(repoOrigin('two')), ['lint'])
  assert.deepEqual(q(repoOrigin('gone')), [])
  assert.deepEqual(q('community'), ['git-stats', 'lint', 'notes'])
  assert.deepEqual(q('official'), ['dusk', 'focus-timer'])
  assert.equal(q('all').length, 5)
  assert.equal(originRepo(repoOrigin('a:b')), 'a:b')
  assert.equal(originRepo('community'), null)
})
