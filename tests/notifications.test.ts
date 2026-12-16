import test from 'node:test'
import assert from 'node:assert/strict'
import { notificationFor, notifyPrefsOf } from '../app/utils/notifications.ts'

test('a reply with background tasks respects finish, focus and privacy settings', () => {
  const thread = { title: 'Private chat', messages: [] }
  const prefs = notifyPrefsOf({})
  const ctx = { windowFocused: false, chatVisible: true, backgroundReply: 'Reply ready · 2 in background' }
  assert.deepEqual(notificationFor('done', thread, prefs, ctx), { title: thread.title, body: ctx.backgroundReply })
  assert.deepEqual(notificationFor('done', thread, { ...prefs, preview: false }, ctx), { title: 'Mango', body: ctx.backgroundReply })
  assert.equal(notificationFor('done', thread, { ...prefs, done: false }, ctx), null)
  assert.equal(notificationFor('done', thread, prefs, { ...ctx, windowFocused: true }), null)
})
