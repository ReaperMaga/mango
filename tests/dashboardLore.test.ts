/**
 * Mango Cloud's Lore pages (server/dashboard): addresses of places in a repository, and what is said about its content.
 *
 *   node --test tests/dashboardLore.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LoreEntry, LoreRevision } from '../server/dashboard/app/api/types.ts'
import { atQuery, cleanPath, crumbs, folderOf, nameOf, readAt, repoAddress, within, type LoreAt } from '../server/dashboard/app/utils/loreAt.ts'
import { bodyOf, byDay, linesOf, momentOf, personName, readable, readmeOf, subjectOf } from '../server/dashboard/app/utils/loreText.ts'

test('a repository\'s address keeps its slashes and never ends like a file', () => {
  assert.equal(repoAddress('handbook'), '/lore/handbook')
  assert.equal(repoAddress('games/skyhold'), '/lore/games/skyhold')
  assert.equal(repoAddress('tools/build.net'), '/lore/tools/build%2Enet')
  assert.equal(decodeURIComponent(repoAddress('a b/c#d')), '/lore/a b/c#d')
})

test('a place survives its address', () => {
  const places: LoreAt[] = [
    { view: 'files', branch: null, path: '', rev: null },
    { view: 'files', branch: 'feature/water', path: 'Content/Maps', rev: null },
    { view: 'file', branch: null, path: 'Source/a b#1.cpp', rev: 'ab12cd' },
    { view: 'history', branch: null, path: 'Content', rev: null },
    { view: 'change', branch: 'main', path: '', rev: 'ab12cd' },
    { view: 'people', branch: 'main', path: '', rev: null },
  ]
  for (const at of places) {
    const query = new URLSearchParams(Object.entries(atQuery(at)).filter((e): e is [string, string] => !!e[1]))
    assert.deepEqual(readAt(Object.fromEntries(new URLSearchParams(query.toString()))), at)
  }
  assert.deepEqual(Object.values(atQuery({})).filter(Boolean), [], 'the top of the default branch needs nothing')
})

test('a place takes only what belongs to it', () => {
  assert.equal(atQuery({ view: 'branches', path: 'a', rev: 'ab12' }).path, undefined)
  assert.equal(atQuery({ view: 'branches', path: 'a', rev: 'ab12' }).rev, undefined)
})

test('a mistyped address leads to the nearest place', () => {
  assert.equal(readAt({ view: 'constructor' }).view, 'files')
  assert.equal(readAt({ view: 'change' }).view, 'history')
  assert.equal(readAt({ view: 'change', rev: '../x' }).view, 'history')
  assert.equal(readAt({ view: 'file' }).view, 'files')
  assert.deepEqual(readAt({ path: ['a/b', 'c'], rev: null }), { view: 'files', branch: null, path: 'a/b', rev: null })
  assert.equal(cleanPath('/a//./b/../c/'), 'a/b/c')
})

test('paths', () => {
  assert.deepEqual(crumbs('a/b c/d.txt').map(c => c.path), ['a', 'a/b c', 'a/b c/d.txt'])
  assert.deepEqual(crumbs(''), [])
  assert.equal(folderOf('a/b/c'), 'a/b')
  assert.equal(folderOf('c'), '')
  assert.equal(nameOf('a/b/c'), 'c')
  assert.equal(within('', 'c'), 'c')
  assert.equal(within('a/b', 'c'), 'a/b/c')
})

test('messages and people', () => {
  assert.equal(subjectOf('\nFix the bridge  \r\n\r\nIt fell.\n'), 'Fix the bridge')
  assert.equal(bodyOf('Fix the bridge\r\n\r\nIt fell.\nTwice.\n'), 'It fell.\nTwice.')
  assert.equal(subjectOf('  \n'), '')
  assert.equal(bodyOf('One line'), '')
  assert.equal(personName({ handle: 'ada', name: 'Ada Lovelace' }), 'Ada Lovelace')
  assert.equal(personName({ handle: 'build-bot', name: null }), 'build-bot')
})

test('history by day, in the order it came', () => {
  const rev = (rev: string, at: number): LoreRevision => ({ rev, at, number: 1, branch: null, message: '', by: { handle: 'a', name: null }, merge: false })
  const day = 86_400_000
  const days = byDay([rev('d', 2 * day + 5), rev('c', 2 * day), rev('b', day), rev('a', 3)], (a, b) => Math.floor(a / day) === Math.floor(b / day))
  assert.deepEqual(days.map(d => d.revisions.map(r => r.rev).join('')), ['dc', 'b', 'a'])
})

test('which README is shown', () => {
  const entry = (name: string, kind: LoreEntry['kind'] = 'file'): LoreEntry => ({ name, kind, size: 1, executable: false, last: null })
  assert.equal(readmeOf([entry('readme.md'), entry('README.md')])?.name, 'README.md')
  assert.equal(readmeOf([entry('Readme.markdown')])?.name, 'Readme.markdown')
  assert.equal(readmeOf([entry('README.md', 'dir'), entry('README.txt'), entry('OLD_README.md')]), null)
})

test('lines of a file', () => {
  assert.deepEqual(linesOf(''), { text: '', count: 0 })
  assert.deepEqual(linesOf('a\r\nb\r\n'), { text: 'a\nb', count: 2 })
  assert.deepEqual(linesOf('a\n\n'), { text: 'a\n', count: 2 })
  assert.deepEqual(linesOf('\n'), { text: '', count: 1 })
})

test('a moment no calendar has breaks nothing', () => {
  assert.equal(momentOf(1_700_000_000_000), 1_700_000_000_000)
  for (const at of [1.8e19, -9e15, Number.NaN]) assert.doesNotThrow(() => new Date(momentOf(at)).toISOString())
})

test('Markdown that would hold the page up is shown as its text', () => {
  assert.ok(readable('# A\n\n> - one\n>   - two\n\n- - -\n\n' + '-'.repeat(200) + '\n' + '*'.repeat(200)))
  assert.ok(!readable('a\n' + '>'.repeat(20_000) + ' x'))
  assert.ok(!readable('- '.repeat(5000) + 'x'))
  assert.ok(!readable('a'.repeat(200_000)))
})
