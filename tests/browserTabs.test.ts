/**
 * The browser's address and chat-link handling: which addresses are local dev pages to open
 * in Mango, and which links name a local file to serve for the browser view. Plain Node:
 *
 *   node --test tests/browserTabs.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatFileLocation, isLocalDevUrl, localFileLink, normalizeAddress, projectLink, projectMarkdownFile, chatFilePreview } from '../app/utils/browserTabs.ts'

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

test('chat links to markdown files in the chat\'s folder open as project files', () => {
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'docs/plan.md'), 'docs/plan.md')
  assert.equal(projectMarkdownFile('C:\\work\\mango', './docs/plan.md#goals'), 'docs/plan.md')
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'README.md:12'), 'README.md')
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'c:/Work/Mango/docs/Plan.MD'), 'docs/Plan.MD')
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'C:\\work\\mango\\docs\\plan.md'), 'docs/plan.md')
  assert.equal(projectMarkdownFile('/home/me/shop', '/home/me/shop/notes.markdown'), 'notes.markdown')
  assert.equal(projectMarkdownFile('env://h1/dev/home/agent/shop', '/home/agent/shop/docs/a.mdx'), 'docs/a.mdx')
  assert.equal(projectMarkdownFile('env://h1/dev/home/agent/shop', 'docs/a.md'), 'docs/a.md')
  // Outside the folder, climbing out of it, other types: the browser, as before.
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'C:/work/mango-other/plan.md'), null)
  assert.equal(projectMarkdownFile('/home/me/shop', '/home/Me/shop/notes.md'), null)
  assert.equal(projectMarkdownFile('C:\\work\\mango', '../secrets/plan.md'), null)
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'docs/page.html'), null)
  assert.equal(projectMarkdownFile('C:\\work\\mango', 'shot.png'), null)
})

test('file tabs from chat links use project-relative paths and decode only once', () => {
  const link = (href: string, root = '/work/art') => projectLink(root, localFileLink(href) ?? '')
  assert.equal(link('/home/agent/art/Scene.blend', 'env://h/dev/home/agent/art'), 'Scene.blend')
  assert.equal(link('./models/a%20b.blend'), 'models/a b.blend')
  assert.equal(link('/work/art/Model.BLEND'), 'Model.BLEND')
  assert.equal(link('file:///work/art/100%2520.blend'), '100%20.blend')
  assert.equal(link('file:///C:/Work/Orchard/Tree.blend', 'c:\\work\\orchard'), 'Tree.blend')
  assert.equal(link('assets\\Tree.blend'), 'assets/Tree.blend')
  for (const bad of ['/work/art2/out.blend', '../out.blend', 'file:///tmp/other.blend',
    'art/%2e%2e/out.blend', 'x%01y.blend', 'x%00.blend', 'C:/outside.blend', 'asset:stream.blend', 'dir/']) {
    assert.equal(link(bad), null, bad)
  }
  assert.equal(projectLink('', 'Tree.blend'), null)
})

test('remote chat exports stay on the same machine and use a single file name', () => {
  const base = 'env://host/dev/work/project'
  const path = localFileLink('file:///tmp/chat%20export/CC-Discord-Bot-chat.txt')!
  assert.deepEqual(chatFilePreview(base, path), {
    kind: 'text', root: 'env://host/dev/tmp/chat export', file: 'CC-Discord-Bot-chat.txt',
  })
  assert.equal(chatFilePreview('/work/project', path)?.root, '/tmp/chat export')
  for (const bad of ['../chat.txt', '/tmp/../chat.txt', '//host/chat.txt', '/tmp/tool.exe', '/tmp/a%00.txt']) {
    assert.equal(chatFilePreview(base, localFileLink(bad) ?? ''), null)
  }
})

test('preview common exports without executing code or crossing machines', () => {
  for (const ext of ['log', 'MD', 'csv', 'jsonl', 'yaml', 'ts', 'py', 'rs', 'html', 'svg', 'diff']) {
    assert.equal(chatFilePreview('env://h/dev/project', '/tmp/report.' + ext)?.kind, 'text')
  }
  for (const ext of ['PNG', 'jpeg', 'webp', 'avif', 'gif', 'bmp']) {
    assert.equal(chatFilePreview('env://h/dev/project', '/tmp/report.' + ext)?.kind, 'image')
  }
  assert.deepEqual(chatFilePreview('C:\\work', 'D:\\output\\report.json'), {
    kind: 'text', root: 'D:/output', file: 'report.json',
  })
  assert.equal(chatFilePreview('C:/work', 'D:/report.json')?.root, 'D:/')
  for (const path of ['C:/a.log', '/tmp/a.zip', '/tmp/a.log:stream.txt', '/tmp/./a.txt', '/tmp/a\\b.txt']) {
    assert.equal(chatFilePreview('env://h/dev/project', path), null)
  }
  assert.equal(chatFilePreview('env://broken', '/tmp/a.log'), null)
})

test('source locations leave the file extension and Windows drive intact', () => {
  for (const suffix of [':42', ':42:5', '#L42', '#L42-L46', '#L42C5']) {
    assert.deepEqual(chatFileLocation('D:/src/a.ts' + suffix), { file: 'D:/src/a.ts', line: 42 })
  }
  assert.deepEqual(chatFileLocation('a.md#section'), { file: 'a.md#section', line: null })
})
