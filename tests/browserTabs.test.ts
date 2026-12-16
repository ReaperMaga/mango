/**
 * The browser's address and chat-link handling: which addresses are local dev pages to open
 * in Mango, and which links name a local file to serve for the browser view. Plain Node:
 *
 *   node --test tests/browserTabs.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLocalDevUrl, localFileLink, normalizeAddress } from '../app/utils/browserTabs.ts'

test('local dev pages open in Mango, but never Mango\'s own origins', () => {
  assert.equal(isLocalDevUrl('http://localhost:3000/'), true)
  assert.equal(isLocalDevUrl('http://127.0.0.1:8080/x'), true)
  assert.equal(isLocalDevUrl('http://app.localhost/'), true)
  assert.equal(isLocalDevUrl('http://tauri.localhost/#'), false)
  assert.equal(isLocalDevUrl('http://ipc.localhost/'), false)
  assert.equal(isLocalDevUrl('http://asset.localhost/x'), false)
  assert.equal(isLocalDevUrl('tauri://localhost/'), false)
})

test('typed addresses drop Mango\'s own origins instead of routing them to the browser', () => {
  assert.equal(normalizeAddress('localhost:3000'), 'http://localhost:3000/')
  assert.equal(normalizeAddress('http://tauri.localhost/#'), null)
  assert.equal(normalizeAddress('tauri.localhost'), null)
  assert.equal(normalizeAddress('http://ipc.localhost/'), null)
  assert.equal(normalizeAddress('https://example.com/x'), 'https://example.com/x')
})

test('chat links to local files keep their path; web links, anchors and other schemes do not', () => {
  assert.equal(localFileLink('Crop-Lineup-Concept.png'), 'Crop-Lineup-Concept.png')
  assert.equal(localFileLink('docs/my%20page.html'), 'docs/my page.html')
  assert.equal(localFileLink('C:/art/concept.png'), 'C:/art/concept.png')
  assert.equal(localFileLink('C:\\art\\concept.png'), 'C:\\art\\concept.png')
  assert.equal(localFileLink('file:///tmp/page.html'), '/tmp/page.html')
  assert.equal(localFileLink('https://example.com/x'), null)
  assert.equal(localFileLink('mailto:a@b.c'), null)
  assert.equal(localFileLink('#section'), null)
  assert.equal(localFileLink('javascript:alert(1)'), null)
  assert.equal(localFileLink(''), null)
})
