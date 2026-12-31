import test from 'node:test'
import assert from 'node:assert/strict'
import { replyImagePath, savedScreenshot } from '../app/utils/imagePaths.ts'

test('chat images resolve in the current environment only', () => {
  const base = 'env://host/unity/work'
  assert.equal(replyImagePath('sandbox:/tmp/shop%20overview.gif', base), '/tmp/shop overview.gif')
  assert.equal(replyImagePath('env://host/unity/tmp/shop.png', base), '/tmp/shop.png')
  assert.equal(replyImagePath('shop.png', base), 'shop.png')
  for (const href of ['sandbox://host/foo', 'https://host/foo', 'env://other/unity/x', 'env://host/unity2/x', 'data:image/png;base64,abc']) {
    assert.equal(replyImagePath(href, base), null)
  }
  assert.equal(replyImagePath('env://host/unity/tmp/shop.png', '/work'), null)
})

test('old screenshot previews can refer to a saved screenshot', () => {
  assert.equal(savedScreenshot('Screenshot of Unity, saved as /tmp/screenshots/a.png'), '/tmp/screenshots/a.png')
  assert.equal(savedScreenshot('saved as /tmp/screenshots/../a.png'), undefined)
  assert.equal(savedScreenshot('saved as https://host/a.png'), undefined)
})
