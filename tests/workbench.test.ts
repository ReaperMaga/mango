import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workbenchOf } from '../app/utils/workbench.ts'

test('older windows and invalid positions fall back independently', () => {
  const defaults = { sidebar: 'left', tools: 'right', dock: 'bottom', widgets: [], statusBar: 'bottom' }
  assert.deepEqual(workbenchOf(), defaults)
  assert.deepEqual(workbenchOf(null), defaults)
  assert.deepEqual(workbenchOf({ tools: 'top', dock: 'top' }), { ...defaults, dock: 'top' })
  // Layouts saved while the tool icons had a strip of their own keep the rest.
  assert.deepEqual(workbenchOf({ sidebar: 'right', strip: 'left' }), { ...defaults, sidebar: 'right' })
})

test('the saved positions are independent of later edits to the preview', () => {
  const draft = { sidebar: 'right', tools: 'left', dock: 'top' }
  const saved = workbenchOf(draft)
  assert.deepEqual(saved, { ...draft, widgets: [], statusBar: 'bottom' })
  draft.sidebar = 'left'
  assert.equal(saved.sidebar, 'right')
})

test('widgets keep insertion order and discard unknown or duplicate entries', () => {
  const saved = workbenchOf({ widgets: ['clock', null, 'usage', 'clock', 'bogus'], statusBar: 'top' })
  assert.deepEqual(saved.widgets, ['clock', 'usage'])
  assert.equal(saved.statusBar, 'top')
  const preview = workbenchOf(saved)
  preview.widgets.pop()
  assert.deepEqual(saved.widgets, ['clock', 'usage'])
  assert.deepEqual(workbenchOf({ widgets: 'usage' }).widgets, [])
})
