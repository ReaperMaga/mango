import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeCollection } from '../plugins/planner/src/model.ts'
import { treeOf, reference, workspaceInfo, isImage, hrefFor } from '../plugins/planner/src/workspace.ts'
import { parse, fitsRichText, writeBlocks } from '../plugins/planner/src/item/notes/markdown.ts'

function node(id: string, parentId?: string, kind = 'folder') {
  return normalizeCollection({ name: id, workspace: { kind, parentId } }, { id, createdAt: 0, updatedAt: 0 })
}
test('missing parents and cyclic moves from different devices retain every node once', () => {
  const nodes = [node('one', 'two'), node('two','one'), node('orphan','gone'), node('three','two','database'), node('child','three')]
  const tree = treeOf(nodes)
  const visited = tree.rows(new Set()).map(row => row.node.id)
  assert.equal(visited.length, nodes.length)
  assert.equal(new Set(visited).size, nodes.length)
  assert.equal(tree.path('orphan').length, 1)
  assert.equal(tree.path('three').length, 3)
  assert.equal(tree.path('child').length, 1)
  assert.equal(tree.rows(new Set(['one'])).length, 3)
})
test('link targets are Planner identifiers, never external URLs, prototype keys or paths', () => {
  for (const href of ['javascript:foo', 'planner:page/../p', 'planner:database/__proto__', 'planner:page/p/constructor', 'planner:database/', 'planner:page/a?b']) {
    assert.equal(reference(href), null)
  }
  assert.equal(workspaceInfo({kind:'error'}), undefined)
  assert.deepEqual(workspaceInfo({kind:'page',cover:'https://example.com/image.jpg',parentId:'constructor'}), {kind:'page'})
  assert.equal(isImage('data:image/svg+xml;base64,YQ=='), false)
  assert.equal(isImage('data:image/png;base64,YQ=='), true)
  const href = hrefFor(node('database'), true, 'v1')
  assert.deepEqual(reference(href), {kind:'database',id:'database',detail:'v1'})
})
test('embedded databases survive Markdown editing and stay distinct from inline links', () => {
  const original = 'See [Log](planner:page/log).\n\n[Tasks](planner:database/a/v1)\n\n[Data](planner:database/a/v2)'
  const parsed = parse(original)
  assert.equal(fitsRichText(original,parsed),true)
  assert.deepEqual(parsed.doc.content!.map(n=>n.type), ['paragraph','plannerDatabase','plannerDatabase'])
  assert.equal(writeBlocks(parsed.doc.content!),original)
  for (const language of ['planner-callout','planner-toggle Why','planner-transcript']) {
    const md = ['~~~'+language,'<script> & text','~~~'].join('\n')
    assert.ok(fitsRichText(md))
    assert.equal(parse(writeBlocks(parse(md).doc.content!)).doc.content![0]!.attrs!.language,language)
  }
})
