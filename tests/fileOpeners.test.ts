/** Where project files open by type (built-in defaults, the user's rules over them), and what never goes to another app. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  BROWSER_TYPES, DEFAULT_SYSTEM_GROUPS, RUNNABLE, artworkPreview, cleanExt, defaultOpener, extOf, extProblem, isRunnable, newRuleOpener, normalizeFileOpeners, openerFor, openersFor,
} from '../app/utils/fileOpeners.ts'

test('a file has a type: its extension, lower case', () => {
  assert.equal(extOf('art/Rig.FBX'), 'fbx')
  assert.equal(extOf('art\\scene.blend'), 'blend')
  assert.equal(extOf('a.blend/notes'), '')
  assert.equal(extOf('.blend'), '')
  assert.equal(extOf('Makefile'), '')
})

test('types are typed in any form', () => {
  assert.equal(cleanExt(' .Blend '), 'blend')
  assert.equal(cleanExt('*.fbx'), 'fbx')
  assert.equal(cleanExt('psd'), 'psd')
})

test('without rules, blend and fbx files open in the system app, other files in Mango', () => {
  assert.equal(openerFor([], 'scene.blend'), 'system')
  assert.equal(openerFor([], 'art/Rig.FBX'), 'system')
  assert.equal(openerFor([], 'src/main.rs'), 'mango')
  assert.equal(openerFor([], 'scene.blend1'), 'mango')
  assert.equal(openerFor([], 'Makefile'), 'mango')
})

test("the user's rules override the defaults type by type", () => {
  const rules = [{ ext: 'pdf', open: 'mango' as const }, { ext: 'usda', open: 'system' as const }]
  assert.equal(openerFor(rules, 'manual.pdf'), 'mango')
  assert.equal(openerFor(rules, 'stage.usda'), 'system')
  assert.equal(openerFor(rules, 'scene.blend'), 'system')
})

test('sound and video open in Mango by default, like pictures and other text files', () => {
  for (const file of ['clip.mp4', 'clip.mov', 'clip.webm', 'clip.mkv', 'song.mp3', 'tone.wav', 'voice.ogg', 'track.flac']) {
    assert.equal(openerFor([], file), 'mango', file)
  }
})

test('a new rule starts away from the default', () => {
  assert.equal(newRuleOpener('blend'), 'mango')
  assert.equal(newRuleOpener('usda'), 'system')
})

test('no default is runnable or repeated', () => {
  const all = Object.values(DEFAULT_SYSTEM_GROUPS).flat()
  assert.equal(new Set(all).size, all.length)
  assert.ok(all.every(e => !isRunnable(e) && defaultOpener(e) === 'system' && extProblem(e) === null))
})

test('runnable types never go to another app, whatever was saved', () => {
  const rules = [{ ext: 'exe', open: 'system' as const }, { ext: 'sh', open: 'system' as const }]
  assert.equal(openerFor(rules, 'setup.exe'), 'mango')
  assert.equal(openerFor(rules, 'run.SH'), 'mango')
  assert.equal(extProblem('bat'), 'runnable')
  assert.deepEqual(normalizeFileOpeners(rules), [])
})

test('the browser is offered only for what it can show', () => {
  assert.deepEqual(openersFor('html'), ['mango', 'system', 'browser'])
  assert.deepEqual(openersFor('pdf'), ['mango', 'system', 'browser'])
  assert.deepEqual(openersFor('blend'), ['mango', 'system'])
  assert.equal(openerFor([{ ext: 'html', open: 'browser' }], 'site/index.HTML'), 'browser')
  assert.equal(openerFor([{ ext: 'blend', open: 'browser' }], 'a.blend'), 'system')
})

test("the browser's types are the ones the Files menu offers Open in browser for", () => {
  const src = readFileSync(new URL('../app/utils/fileIcons.ts', import.meta.url), 'utf8')
  const pattern = src.match(/isBrowserFile = \(file: string\) => \/(.+)\/i\.test\(file\)/)?.[1]
  assert.ok(pattern, 'isBrowserFile found')
  const shown = new RegExp(pattern, 'i')
  const candidates = new Set([...BROWSER_TYPES, ...Object.values(DEFAULT_SYSTEM_GROUPS).flat(), 'rs', 'json', 'css', 'mov', 'docx', 'tiff'])
  for (const ext of candidates) assert.equal(shown.test(`a.${ext}`), (BROWSER_TYPES as readonly string[]).includes(ext), ext)
})

test('what a typed type can be', () => {
  assert.equal(extProblem(''), 'empty')
  assert.equal(extProblem('a b'), 'invalid')
  assert.equal(extProblem('tar.gz'), 'invalid')
  assert.equal(extProblem('blend', [{ ext: 'blend', open: 'mango' }]), 'taken')
  assert.equal(extProblem('blend'), null)
})

test('saved rules: missing or empty is none, junk is left out', () => {
  assert.deepEqual(normalizeFileOpeners(undefined), [])
  assert.deepEqual(normalizeFileOpeners([]), [])
  assert.deepEqual(normalizeFileOpeners([
    { ext: '.Blend', open: 'mango' }, { ext: 'blend', open: 'system' }, { ext: 'fbx', open: 'browser' },
    { ext: 'html', open: 'browser' }, null, 'psd', { ext: 'psd', open: 'elsewhere' },
  ]), [{ ext: 'blend', open: 'mango' }, { ext: 'html', open: 'browser' }])
})

test('the backend refuses the same runnable types', () => {
  const rust = readFileSync(new URL('../src-tauri/src/file_ops.rs', import.meta.url), 'utf8')
  const body = rust.match(/RUNNABLE_EXTENSIONS: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? ''
  const listed = [...body.matchAll(/"([^"]+)"/g)].map(m => m[1])
  assert.deepEqual(listed, [...RUNNABLE])
})

test('a model or artwork can open a matching render, preferring GIFs and explicit previews', () => {
  const entries = ['art/Scene.png', 'art/Scene.Gif', 'art/Scene.preview.gif', 'other/Scene.gif', 'art/Scene.gif.exe']
    .map(path => ({ path, isDir: false }))
  assert.equal(artworkPreview('art/Scene.BLEND', entries), 'art/Scene.preview.gif')
  assert.equal(artworkPreview('art/Scene.psd', entries.slice(0, 2)), 'art/Scene.Gif')
  assert.equal(artworkPreview('art/Scene.fbx', entries.slice(0, 1)), 'art/Scene.png')
  assert.equal(artworkPreview('art/Scene.blend', entries.slice(3)), null)
  assert.equal(artworkPreview('art/Scene.blend', [{ path: 'art/Scene.gif', isDir: true }]), null)
  assert.equal(artworkPreview('art/Scene.sh', entries), null)
})
