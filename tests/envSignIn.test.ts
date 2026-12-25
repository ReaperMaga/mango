import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newSignIn, pageName, readSignIn } from '../app/utils/envSignIn.ts'

test('Claude Code: the page, then the code to paste back', () => {
  const s = newSignIn()
  assert.deepEqual(readSignIn(s, "Browser didn't open? Use the url below:\r\nhttps://claude.ai/oauth/authorize?code=true&state=x\r\n"), [])
  assert.equal(s.link, 'https://claude.ai/oauth/authorize?code=true&state=x')
  assert.equal(s.wantsCode, false)
  readSignIn(s, 'Paste code here if prompted > ')
  assert.equal(s.wantsCode, true)
  assert.equal(pageName(s.link), 'claude.ai')
})

test('Codex and GitLab: the code to enter on their page', () => {
  const codex = newSignIn()
  readSignIn(codex, 'Open https://auth.openai.com/codex/device and enter this code:\n  \x1b[1mB7Q2-M9XKD\x1b[0m\n')
  assert.equal(codex.code, 'B7Q2-M9XKD')
  assert.equal(codex.link, 'https://auth.openai.com/codex/device')
  const gitlab = newSignIn()
  readSignIn(gitlab, 'First copy your one-time code: ABCD1234\nThen open this URL: https://gitlab.com/oauth/device\n')
  assert.equal(gitlab.code, 'ABCD1234')
})

test('GitHub: its questions are answered once, and other links are not the sign-in page', () => {
  const s = newSignIn()
  assert.deepEqual(readSignIn(s, 'A new release of gh is available: https://github.com/cli/cli/releases/tag/v2\n! First copy your one-time code: 1A2B-3C4D\nPress Enter to open https://github.com/login/device in your browser... '), ['\r'])
  assert.deepEqual(readSignIn(s, 'still here\n'), [])
  assert.equal(s.link, 'https://github.com/login/device')
  assert.equal(s.code, '1A2B-3C4D')
})

test('Lore: its sign-in page and code, from whatever server it runs on', () => {
  const s = newSignIn()
  readSignIn(s, '\x1b[2m$ lore login --no-browser lore://lore.example.com\x1b[0m\r\nLogin at: \x1b[4mhttps://lore.example.com/login?session=6f2a\x1b[0m\r\nCode: WXYZ-2345\r\n')
  assert.equal(s.link, 'https://lore.example.com/login?session=6f2a')
  assert.equal(s.code, 'WXYZ-2345')
  assert.equal(pageName(s.link), 'lore.example.com')
  // A link printed without the login line is not taken for a sign-in page.
  const other = newSignIn()
  readSignIn(other, 'See https://example.com/notes for details.\n')
  assert.equal(other.link, null)
})
