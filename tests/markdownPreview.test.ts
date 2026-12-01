/**
 * The Markdown preview's plain parts: which files have one, where links and pictures point inside
 * the project, GitHub's heading anchors, the line each block starts on, and the line <-> place mapping
 * that keeps the editor and the preview scrolled together.
 *
 *   node --test tests/markdownPreview.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Marked } from 'marked'
import {
  anchorLine, fenceLanguage, folderOf, isMarkdownFile, lineForTop, linkTarget, orderedAnchors, projectFile, slugger, tokenLines, topForLine,
} from '../app/utils/markdownPreview.ts'

test('Markdown files by their extension', () => {
  for (const f of ['README.md', 'docs/guide.MD', 'a.markdown', 'notes.mdx', 'x.mdown']) assert.ok(isMarkdownFile(f), f)
  for (const f of ['md', 'readme', 'a.md.txt', 'mdfile.ts']) assert.ok(!isMarkdownFile(f), f)
})

test('a file\'s folder in the project', () => {
  assert.equal(folderOf('README.md'), '')
  assert.equal(folderOf('docs/guide/a.md'), 'docs/guide')
})

test('relative paths resolve inside the project and never leave it', () => {
  assert.equal(projectFile('docs', 'img/a.png'), 'docs/img/a.png')
  assert.equal(projectFile('docs', './img/../logo.svg'), 'docs/logo.svg')
  assert.equal(projectFile('docs/guide', '../../README.md'), 'README.md')
  assert.equal(projectFile('docs', '/assets/icon.png'), 'assets/icon.png')
  assert.equal(projectFile('', 'my%20file.md'), 'my file.md')
  assert.equal(projectFile('docs', 'img\\a.png'), 'docs/img/a.png')
  assert.equal(projectFile('docs', '../../etc/passwd'), null)
  assert.equal(projectFile('', '..'), null)
  assert.equal(projectFile('', 'https://example.com/a.png'), null)
  assert.equal(projectFile('', '//example.com/a.png'), null)
  assert.equal(projectFile('', 'C:\\Windows\\a.png'), null)
  assert.equal(projectFile('', 'javascript:alert(1)'), null)
  assert.equal(projectFile('docs', '.'), 'docs')
  assert.equal(projectFile('', ''), null)
})

test('what a link points at', () => {
  assert.deepEqual(linkTarget('docs', '#Usage%20notes'), { kind: 'anchor', anchor: 'Usage notes' })
  assert.deepEqual(linkTarget('docs', '#'), { kind: 'none' })
  assert.deepEqual(linkTarget('', 'https://example.com/x'), { kind: 'web', href: 'https://example.com/x' })
  assert.deepEqual(linkTarget('', 'mailto:a@b.c'), { kind: 'web', href: 'mailto:a@b.c' })
  assert.deepEqual(linkTarget('docs', 'guide.md#install'), { kind: 'file', file: 'docs/guide.md', anchor: 'install', folder: false })
  assert.deepEqual(linkTarget('docs', '../src/main.rs#L12'), { kind: 'file', file: 'src/main.rs', anchor: 'L12', folder: false })
  assert.deepEqual(linkTarget('', 'docs/'), { kind: 'file', file: 'docs', anchor: null, folder: true })
  assert.deepEqual(linkTarget('', 'a.md?plain=1'), { kind: 'file', file: 'a.md', anchor: null, folder: false })
  assert.deepEqual(linkTarget('', 'javascript:alert(1)'), { kind: 'none' })
  assert.deepEqual(linkTarget('', 'file:///etc/passwd'), { kind: 'none' })
  assert.deepEqual(linkTarget('', '../outside.md'), { kind: 'none' })
})

test('lines named the way GitHub does', () => {
  assert.equal(anchorLine('L12'), 12)
  assert.equal(anchorLine('L12-L20'), 12)
  assert.equal(anchorLine('install'), null)
  assert.equal(anchorLine(null), null)
})

test('heading anchors as GitHub makes them', () => {
  const slug = slugger()
  assert.equal(slug('What Mango is'), 'what-mango-is')
  assert.equal(slug('Git safety in the backend'), 'git-safety-in-the-backend')
  assert.equal(slug('The IPC contract: `ipc.ts`!'), 'the-ipc-contract-ipcts')
  assert.equal(slug('Über uns'), 'über-uns')
  assert.equal(slug('snake_case and-dash'), 'snake_case-and-dash')
  assert.equal(slug('What Mango is'), 'what-mango-is-1')
  assert.equal(slug('What Mango is'), 'what-mango-is-2')
})

test('each top-level block knows its first line', () => {
  const md = new Marked({ gfm: true })
  const text = '# Title\n\nA paragraph\nover two lines.\n\n- a\n- b\n\n```ts\nconst x = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<details>\n\nhidden\n\n</details>\n'
  const tokens = md.lexer(text)
  assert.equal(tokens.map(t => t.raw).join(''), text, 'the blocks cover the text exactly')
  const lines = tokenLines(tokens)
  const at = (type: string, nth = 0) => lines[tokens.map((t, i) => [t.type, i] as const).filter(([k]) => k === type)[nth]![1]]
  assert.equal(at('heading'), 1)
  assert.equal(at('paragraph'), 3)
  assert.equal(at('list'), 6)
  assert.equal(at('code'), 9)
  assert.equal(at('table'), 13)
  assert.equal(at('html'), 17)
  assert.equal(at('paragraph', 1), 19)
  // Windows line ends read the same.
  const crlf = md.lexer('# A\r\n\r\nB\r\n')
  const crlfLines = tokenLines(crlf)
  assert.deepEqual(crlf.map((t, i) => [t.type, crlfLines[i]]).filter(([type]) => type !== 'space'), [['heading', 1], ['paragraph', 3]])
})

test('anchors keep only what goes forward in both line and place', () => {
  assert.deepEqual(
    orderedAnchors([{ line: 1, top: 0 }, { line: 5, top: 100 }, { line: 7, top: 100 }, { line: 6, top: 300 }, { line: 9, top: 80 }, { line: 12, top: 400 }]),
    [{ line: 1, top: 0 }, { line: 5, top: 100 }, { line: 7, top: 100 }, { line: 12, top: 400 }],
  )
})

test('a line maps to a place and back', () => {
  const anchors = [{ line: 3, top: 30 }, { line: 10, top: 200 }, { line: 20, top: 600 }]
  assert.equal(topForLine(anchors, 3), 30)
  assert.equal(topForLine(anchors, 10), 200)
  assert.equal(topForLine(anchors, 15), 400)
  assert.equal(topForLine(anchors, 1), 0)
  assert.equal(topForLine(anchors, 2), 15)
  assert.equal(topForLine(anchors, 50), 600)
  assert.equal(topForLine([], 4), 0)
  for (const line of [1, 2, 3, 6.5, 10, 14, 19.9]) assert.ok(Math.abs(lineForTop(anchors, topForLine(anchors, line)) - line) < 1e-9, String(line))
  assert.equal(lineForTop(anchors, 10_000), 20)
  assert.equal(lineForTop([], 50), 1)
  // Two blocks at one place (an empty one): no division by nothing.
  assert.equal(lineForTop([{ line: 1, top: 0 }, { line: 2, top: 0 }, { line: 4, top: 40 }], 20), 3)
})

test('a fenced block\'s language as Monaco names it', () => {
  const langs = [
    { id: 'typescript', aliases: ['TypeScript', 'ts'], extensions: ['.ts', '.tsx'] },
    { id: 'rust', aliases: ['Rust'], extensions: ['.rs'] },
    { id: 'shell', aliases: ['Shell', 'sh'], extensions: ['.sh', '.bash'] },
    { id: 'html', aliases: ['HTML'], extensions: ['.html'] },
    { id: 'ini', extensions: ['.ini'] },
  ]
  assert.equal(fenceLanguage('ts', langs), 'typescript')
  assert.equal(fenceLanguage('TypeScript', langs), 'typescript')
  assert.equal(fenceLanguage('rs', langs), 'rust')
  assert.equal(fenceLanguage('rust {.numberLines}', langs), 'rust')
  assert.equal(fenceLanguage('bash', langs), 'shell')
  assert.equal(fenceLanguage('vue', langs), 'html')
  assert.equal(fenceLanguage('vue', [...langs, { id: 'vue', aliases: ['Vue'], extensions: ['.vue'] }]), 'vue')
  assert.equal(fenceLanguage('toml', langs), 'ini')
  assert.equal(fenceLanguage('', langs), null)
  assert.equal(fenceLanguage('brainfuck', langs), null)
})
