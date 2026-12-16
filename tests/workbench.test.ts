import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workbenchOf } from '../app/utils/workbench.ts'

test('older windows and invalid positions fall back independently', () => {
  const defaults = { sidebar: 'left', tools: 'right', strip: 'right', dock: 'bottom', widgets: [], statusBar: 'bottom' }
  assert.deepEqual(workbenchOf(), defaults)
  assert.deepEqual(workbenchOf(null), defaults)
  assert.deepEqual(workbenchOf({ tools: 'top', dock: 'top', strip: 1 }), { ...defaults, dock: 'top' })
})

test('the saved positions are independent of later edits to the preview', () => {
  const draft = { sidebar: 'right', tools: 'left', strip: 'left', dock: 'top' }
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
