import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanExcerpt, failureExcerpts, normalizeSource } from '../app/utils/orchestrationSource.ts'

test('source snapshots keep only the fields needed to identify the original', () => {
  const source = { kind: 'issue', id: '32', title: 'Bug', repo: 'a/b', url: 'https://github.com/a/b/issues/32' }
  assert.deepEqual(normalizeSource({ ...source, url: source.url + '?token=sample#comment', body: 'private' }), source)
  assert.equal(normalizeSource({ ...source, id: 'invalid' }), undefined)
  assert.equal(normalizeSource({ ...source, url: 'javascript:alert(1)' })?.url, undefined)
  assert.equal(normalizeSource({ ...source, url: 'https://me:password@example.org/' })?.url, undefined)
  assert.equal(normalizeSource({ ...source, kind: 'unknown' }), undefined)
  assert.equal(normalizeSource({ ...source, kind: 'chat', pluginId: 'other' })?.pluginId, undefined)
  assert.equal(normalizeSource({ ...source, kind: 'chat', id: 'x'.repeat(201) }), undefined)
})

test('Planner attribution travels as plain data even without an installed plugin', () => {
  const source = { kind: 'planner', pluginId: 'planner', id: 'collection-id:item-id', title: 'Plan migration' }
  assert.deepEqual(normalizeSource(JSON.parse(JSON.stringify(source))), source)
})

test('failure previews are opt-in fragments of failed steps with common credentials removed', () => {
  const failure = { name: 'tests', state: 'failure', lines: [
    'outside fragment', ...Array(15).fill('line'), 'Authorization: Bearer private',
    'https://me:private@host/repo', '\x1b[31merror\x1b[0m',
  ] }
  const previews = failureExcerpts([{ name: 'earlier', state: 'success', lines: ['unrelated'] }, ...Array(5).fill(failure)])
  assert.equal(previews.length, 3)
  for (const snippet of previews) {
    assert.ok(snippet.length <= 2000)
    assert.doesNotMatch(snippet, /fragment|private|unrelated|31m/)
    assert.match(snippet, /error/)
  }
  assert.equal(failure.lines.length, 19)
  assert.deepEqual(failureExcerpts([]), [])
})

test('redacts multiline private keys, common CLI flags, sensitive fields and hidden text', () => {
  const input = [
    '<!-- private -->', 'API_KEY=private', 'CI_JOB_TOKEN: private', '--password private', 'ghp_private',
    '-----BEGIN OPENSSH PRIVATE KEY-----', 'private', '-----END OPENSSH PRIVATE KEY-----', 'done',
  ].join('\n')
  assert.doesNotMatch(cleanExcerpt(input), /private/i)
  assert.match(cleanExcerpt(input), /done/)
  assert.equal(cleanExcerpt('x'.repeat(13000)).length, 12000)
})
