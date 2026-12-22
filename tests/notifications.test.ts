import test from 'node:test'
import assert from 'node:assert/strict'
import { notificationFor, notifyPrefsOf, runNotificationFor } from '../app/utils/notifications.ts'

test('a reply with background tasks respects finish, focus and privacy settings', () => {
  const thread = { title: 'Private chat', messages: [] }
  const prefs = notifyPrefsOf({})
  const ctx = { windowFocused: false, chatVisible: true, backgroundReply: 'Reply ready · 2 in background' }
  assert.deepEqual(notificationFor('done', thread, prefs, ctx), { title: thread.title, body: ctx.backgroundReply })
  assert.deepEqual(notificationFor('done', thread, { ...prefs, preview: false }, ctx), { title: 'Mango', body: ctx.backgroundReply })
  assert.equal(notificationFor('done', thread, { ...prefs, done: false }, ctx), null)
  assert.equal(notificationFor('done', thread, prefs, { ...ctx, windowFocused: true }), null)
})

test('an Orchestrator run speaks through the chat switches: done, needs you (paused), failed', () => {
  const prefs = notifyPrefsOf({})
  assert.deepEqual(runNotificationFor('done', 'Invoicing app', prefs, false), { title: 'Invoicing app', body: 'Team finished.' })
  assert.deepEqual(runNotificationFor('paused', 'Invoicing app', prefs, false, undefined, 'Lead\'s turn failed: **Rate** limited.'),
    { title: 'Invoicing app', body: 'Team paused: Lead\'s turn failed: Rate limited.' })
  assert.equal(runNotificationFor('paused', 'X', { ...prefs, needsYou: false }, false), null)
  assert.equal(runNotificationFor('failed', 'X', prefs, true), null)
  assert.ok(runNotificationFor('failed', 'X', { ...prefs, backgroundOnly: false }, true))
  assert.deepEqual(runNotificationFor('done', 'X', { ...prefs, preview: false }, false), { title: 'Mango', body: 'A team finished its work.' })
  for (const kind of ['incomplete', 'unverified'] as const) {
    assert.equal(runNotificationFor(kind, 'X', { ...prefs, needsYou: false }, false), null)
    assert.match(runNotificationFor(kind, 'X', { ...prefs, done: false }, false)!.body, /Incomplete|Ended unverified/)
  }
  assert.equal(runNotificationFor('exceptions', 'X', prefs, false)?.body, 'Done with exceptions.')
})
