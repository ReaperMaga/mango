import { mockPluginQuestion } from '../app/composables/mockPluginQuestion.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentOf } from '../plugins/planner/src/ai/document.ts'
import { instructions, parseDraft } from '../plugins/planner/src/ai/draft.ts'
import { plan, savedTranscripts, sourceBlock } from '../plugins/planner/src/ai/plan.ts'
import { recording } from '../plugins/planner/src/ai/recording.ts'
import { assignees, verifyContext, contextFor, type Context } from '../plugins/planner/src/ai/target.ts'
import { fitsRichText, parse } from '../plugins/planner/src/item/notes/markdown.ts'
import type { MangoPluginApi } from '../plugins/planner/src/host.ts'
import { valueOf } from '../plugins/planner/src/model.ts'
import { createStore, type StoreHost } from '../plugins/planner/src/store.ts'

const fresh: Context = { target: { kind: 'new' }, rows: [], data: {} }
const mock = {
  title: 'Launch', blocks: ['## Decisions','- [ ] Send email'],
  tables: [{ name: 'Tasks', columns: [{ name:'State', type:'select', options:['Open','Closed'] }, { name:'Count',type:'number' }],
    rows: [{ title:'Review', values:{ State:'Open', Count:4 } },{ title:'Skip' }] }],
}

function workspace() {
  let seq = 0
  const host: StoreHost = {
    data: {
      list: async () => [], get: async () => null, changes: async () => ({ seq, docs: [] }), onChange: () => ({ dispose() {} }),
      write: async ops => ops.map(op => ({
        collection: op.collection, id: op.id, rev: ++seq, seq, createdAt: 1, updatedAt: 2,
        deleted: op.op === 'delete', data: op.op === 'put' ? op.data : null,
      })),
    },
    storage: { get: () => undefined, set() {}, delete() {}, keys: () => [] },
    workspace: { activeProject: () => '/test', onProjectChange: () => ({ dispose() {} }) },
    ui: { toast() {} }, log: { error() {} },
  }
  return createStore(host)
}

test('only strict Planner drafts are accepted, with no supplied paths or execution', () => {
  for (const bad of [
    { ...mock, ops: [{ op:'delete' }] }, { ...mock, blocks:['[x](planner:page/other)'] },
    { ...mock, blocks:['![img](https://bad.example)'] }, { ...mock, blocks:['<script>alert(1)</script>'] },
    { ...mock, tables:[{ ...mock.tables[0], rows:[{ title:'x',index:1 }] }] },
    { ...mock, tables:[{ ...mock.tables[0], rows:[{ title:'x',values:{ State:'absent' } }] }] },
    { ...mock, tables:[{ ...mock.tables[0], rows:[{ title:'x',values:{ mystery:42 } }] }] },
    { title:'X', changes:{ rows:[{title:'outside'}] } }, { ...mock, blocks:Array(601).fill('X') },
    { ...mock, blocks:[{ database:'Tasks', id:'other' }] }, { ...mock, blocks:['<planner:page/other>'] }, { ...mock, blocks:['- item\n\n  <div>x</div>'] },
  ]) assert.throws(() => parseDraft(JSON.stringify(bad),fresh))
  assert.throws(() => parseDraft('{"title":"X","__proto__":{},"blocks":["X"]}',fresh))
  assert.throws(() => instructions(fresh,'ask','x'.repeat(100001),''))
  assert.match(sourceBlock('one\n```\ntwo'),/^````planner-transcript/)
})

test('a drafted page is made of whole blocks, whatever way a model writes them', () => {
  const page = (...blocks: (string | { database: string })[]) => documentOf(blocks, ['Tasks', 'Bugs'].filter(n => blocks.some(b => typeof b !== 'string' && b.database === n)))
  // An item each, or all in one: one tight list.
  assert.equal(page('- a', '- b\n\n- c', '- [ ] d', '- [x] e'), '- a\n- b\n- c\n\n* [ ] d\n* [x] e')
  assert.equal(page('1. a', '2. b', '3. c'), '1. a\n2. b\n3. c')
  assert.equal(page('1. a', '1. b'), '1. a\n2. b')
  assert.equal(page('1. a\n2. b', 'text', '3. c'), '1. a\n2. b\n\ntext\n\n3. c')
  // The title is not repeated, a heading is not bold twice, and rules stand between things.
  assert.equal(page('# Title', '---', '## **Part**', 'text', '---'), '## Part\n\ntext')
  assert.equal(page('# One\n\na\n\n# Two\n\nb'), '# One\n\na\n\n# Two\n\nb')
  // Both ways to write a callout, with plain text in it; nobody else's transcripts.
  assert.equal(page('> [!TIP]\n> Use **this**'), '```planner-callout Tip\nUse this\n```')
  assert.equal(page('> [!warning] Mind the gap\n> - `a`\n> - b'), '```planner-callout Mind the gap\n- a\n- b\n```')
  assert.equal(page('```toggle More\n[link](https://a.example)\n```'), '```planner-toggle More\nlink\n```')
  assert.equal(page('```planner-transcript\nwords\n```'), '```planner-toggle\nwords\n```')
  assert.equal(page('> a quote'), '> a quote')
  // Tags are taken out of text and left in code. Only web links are links.
  assert.equal(page('| a |\n| --- |\n| x<br>y |'), '| a |\n| --- |\n| x y |')
  assert.equal(page('Press <kbd>Esc</kbd>, `Array<string>`'), 'Press Esc, `Array<string>`')
  assert.equal(page('```ts\nconst a: Array<string> = []\n```'), '```ts\nconst a: Array<string> = []\n```')
  assert.equal(page('[a](javascript:alert) [b](https://b.example) [c](attachment:x)'), 'a [b](https://b.example) c')
  assert.equal(page('The Planner: a tool'), 'The Planner: a tool')
  // A database stands where it was put, once.
  assert.equal(page('a', { database:'Tasks' }, 'b', { database:'Tasks' }), 'a\n\n[Tasks](planner:database/draft-0)\n\nb')
  for (const odd of ['a[^1]\n\n[^1]: note', '---\ntitle: x\n---\n\ntext', '[x]: https://a.example\n\n[x]', 'a &copy; b', '<!-- note -->', '\n\n', 'a\\\nb  \nc', 'x < y > z <a and b >']) {
    let body
    try { body = page(odd, 'text') } catch (e) { assert.match(String(e), /plain Markdown/); continue }
    assert.ok(fitsRichText(body), odd)
    assert.deepEqual(parse(body).doc, parse(documentOf([body], [])).doc)
  }
})

test('a page is only what was drafted: remarks about it stay beside it', () => {
  const draft = parseDraft(JSON.stringify({ title:'Plan', note:'I could not\nopen the project.', blocks:['Text'] }),fresh)
  assert.equal(draft.note,'I could not open the project.')
  assert.equal(draft.body,'Text')
  assert.equal(parseDraft(JSON.stringify({ title:'Plan', tables:mock.tables, blocks:[{ database:'Tasks' }] }),fresh).body,undefined)
  assert.equal(parseDraft(JSON.stringify({ title:'Plan', tables:mock.tables, blocks:['a','{"database":"Tasks"}','b','{"database":"Gone"}'] }),fresh).body,
    'a\n\n[Tasks](planner:database/draft-0)\n\nb')
  assert.match(instructions(fresh,'ask','',''),/"- One\\n- Two/)
})

test('a database goes where the page has it, and is not made once it is taken out', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const reply = JSON.stringify({ title:'Plan', blocks:['## Tasks',{ database:'Tasks' },'## End','Text'], tables:mock.tables })
  const draft = parseDraft(reply,fresh)
  draft.tables[0]!.name = 'To [do]'
  const result = plan(store,fresh,draft,{ mode:'create' })
  await store.applyPlan(result.ops,'draft')
  const db = store.collections.value[0]!
  assert.equal(store.items(result.id).items[0]!.body,'## Tasks\n\n[To \\[do\\]](planner:database/' + db.id + ')\n\n## End\n\nText')
  // Deleted in the preview's text, or its check mark cleared.
  for (const change of [(d: typeof draft) => { d.body = '## End\n\nText' }, (d: typeof draft) => { d.tables[0]!.include = false }]) {
    const next = parseDraft(reply,fresh)
    change(next)
    const { ops } = plan(store,fresh,next,{ mode:'create' })
    assert.equal(ops.filter(op => op.kind === 'collection').length,1)
    assert.doesNotMatch(JSON.stringify(ops),/draft-/)
  }
  const empty = parseDraft(reply,fresh)
  empty.body = ''
  assert.throws(() => plan(store,fresh,empty,{ mode:'create' }),/Select/)
})

test('apply an edited page and typed linked databases as one undoable change', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const draft = parseDraft(JSON.stringify(mock),fresh)
  assert.equal(draft.body,'## Decisions\n\n- [ ] Send email\n\n[Tasks](planner:database/draft-0)')
  draft.body = draft.body!.replace('## Decisions\n\n','')
  draft.tables[0]!.rows[1]!.include = false
  draft.tables[0]!.columns[1]!.name = 'Quantity'
  const result = plan(store,fresh,draft,{ mode:'create',source:'reviewed' })
  assert.equal(await store.applyPlan(result.ops,'draft'),true)
  const db = store.collections.value[0]!
  assert.equal(db.name,'Tasks')
  const rows = store.items(db.id).items
  assert.equal(rows.length,1)
  assert.equal(valueOf(rows[0]!,db.properties[0]!),db.properties[0]!.options[0]!.id)
  assert.equal(db.properties[1]!.name,'Quantity')
  assert.equal(valueOf(rows[0]!,db.properties[1]!),4)
  const text = store.items(result.id).items[0]!.body
  assert.equal(text,'- [ ] Send email\n\n[Tasks](planner:database/' + db.id + ')\n\n' + sourceBlock('reviewed'))
  store.undo()
  assert.equal(store.workspace.value.length,0)
  await store.flush()
})

test('selection-only context, explicit replacement and refusal after concurrent edits', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const page = store.createCollection({ name:'Page', page:{ body:'private hello there' }, workspace:{ kind:'page' } })!
  await store.flush()
  const ctx = await contextFor(store,{ kind:'page',collectionId:page.id, selection:{ start:8,end:13,text:'hello' } })
  assert.doesNotMatch(instructions(ctx,'rewrite','',''),/private/)
  const draft = parseDraft('{"title":"Reply","blocks":["hi"]}',ctx)
  const result = plan(store,ctx,draft,{mode:'replace'})
  await store.applyPlan(result.ops,'replace')
  assert.equal(store.items(page.id).items[0]!.body,'private hi there')
  assert.throws(() => plan(store,ctx,draft,{mode:'replace'}),/changed/)
})

test('database changes are confined to selected rows and updates require opt-in', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({ name:'Database' })!
  const row = await store.createItem(db.id,{ title:'Chosen' })
  await store.createItem(db.id,{ title:'Secret' })
  await store.flush()
  const ctx = await contextFor(store,{kind:'database',collectionId:db.id,rowIds:[row!.id]})
  assert.doesNotMatch(instructions(ctx,'edit','',''),/Secret/)
  const response = (index:number) => JSON.stringify({title:'Change',changes:{rows:[{index,title:'New'}]}})
  assert.throws(() => parseDraft(response(2),ctx))
  const draft = parseDraft(response(1),ctx)
  assert.throws(() => plan(store,ctx,draft,{mode:'create'}),/Select/)
  draft.changes!.rows[0]!.include = true
  const result = plan(store,ctx,draft,{mode:'create'})
  assert.equal(result.ops.length,1)
  assert.equal(result.ops[0]!.id,row!.id)
  assert.equal(await store.applyPlan(result.ops,'update'),true)
  assert.equal(store.item(db.id,row!.id)?.title,'New')
})

test('direct dictation never starts desktop capture, and stop drains text once', async () => {
  const text: string[] = []
  let current!: Parameters<MangoPluginApi['voice']['start']>[0]
  const voice: MangoPluginApi['voice'] = {
    async status() { return { model:'test', language:null,ready:true } },
    async start(opts) {
      current = opts
      return { async pause() {}, async resume() {}, async stop() { opts.onText('last','mic') } }
    },
  }
  const r = recording(voice,(s) => text.push(s),assert.fail)
  r.desktop.value = true
  await r.start(true)
  assert.equal(current.desktop,false)
  await r.control(false)
  assert.equal(r.paused.value,true)
  await r.control(false)
  await r.control(true)
  current.onText('late','mic')
  assert.deepEqual(text,['last'])
  await r.start(false)
  current.onText('call','desktop')
  await r.control(true)
  assert.deepEqual(text.slice(1),['[0:00 · Desktop] call','[0:00 · Microphone] last'])
})

test('reusing a transcript never includes neighboring paragraphs or an unfinished fence', () => {
  const voice = 'Alice\n```\nBob'
  const page = ['Private',sourceBlock(voice),'Private',sourceBlock('Second'),'Private','```planner-transcript\nunfinished'].join('\n\n')
  assert.deepEqual(savedTranscripts(page),[voice,'Second'])
})

test('insertion preserves both neighbors and keeps embedded tables on a line of their own', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const page = store.createCollection({ name:'Page', page:{ body:'first\n\nlast' }, workspace:{ kind:'page' } })!
  await store.flush()
  const ctx = await contextFor(store,{ kind:'page',collectionId:page.id, selection:{ start:5,end:5,text:'' } })
  const draft = parseDraft(JSON.stringify({title:mock.title,tables:mock.tables}),ctx)
  assert.throws(() => plan(store,ctx,draft,{mode:'replace'}))
  const result = plan(store,ctx,draft,{mode:'insert'})
  assert.equal(await store.applyPlan(result.ops,'insert'),true)
  const id = store.collections.value[0]!.id
  assert.equal(store.items(page.id).items[0]!.body,'first\n\n[Tasks](planner:database/' + id + ')\n\nlast')
})

test('new schema and typed rows append together, and edited cells are validated again', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({ name:'Roadmap' })!
  await store.flush()
  const ctx = await contextFor(store,{kind:'database',collectionId:db.id})
  const draft = parseDraft(JSON.stringify({title:'Improve',changes:{
    columns:[{name:'Status',type:'status',options:['Open','Closed']},{name:'Due',type:'date'},{name:'Budget',type:'number'}],
    rows:[{title:'Project',values:{Status:'Open',Due:'2027-01-01',Budget:100}}],
  }}),ctx)
  const { columns,rows } = draft.changes!
  rows[0]!.values.Due = '2027-02-31'
  assert.throws(() => plan(store,ctx,draft,{mode:'create'}),/Due/)
  rows[0]!.values.Due = '2027-02-28'
  columns[2]!.include = false
  const result = plan(store,ctx,draft,{mode:'create'})
  await store.applyPlan(result.ops,'append')
  const fields = store.collection(db.id)!.properties
  const row = store.items(db.id).items[0]!
  assert.equal(fields.length,2)
  assert.equal(valueOf(row,fields[0]!),fields[0]!.options[0]!.id)
  assert.deepEqual(valueOf(row,fields[1]!),{ start:'2027-02-28' })
})

test('missing source, missing selected rows and a deleted destination never broaden context', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  await assert.rejects(() => contextFor(store,{ kind:'database',collectionId:'missing' }),/changed/)
  const db = store.createCollection({name:'Existing'})!
  await store.createItem(db.id,{ title:'Private' })
  await store.flush()
  await assert.rejects(() => contextFor(store,{kind:'database',collectionId:db.id,rowIds:['gone']}),/changed/)
  const draft = parseDraft(JSON.stringify(mock),fresh)
  assert.throws(() => plan(store,fresh,draft,{ mode:'create',folderId:'gone' }),/changed/)
  assert.equal(store.workspace.value.length,1)
})

test('row edits that arrive during preview are preserved', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({name:'Existing'})!
  const row = await store.createItem(db.id,{ title:'Initial' })
  await store.flush()
  const ctx = await contextFor(store,{kind:'database',collectionId:db.id})
  const draft = parseDraft(JSON.stringify({title:'Rename',changes:{ rows:[{index:1,title:'Draft'}] }}),ctx)
  draft.changes!.rows[0]!.include = true
  store.updateItem(db.id,row!.id,{ title:'Changed elsewhere' })
  assert.throws(() => plan(store,ctx,draft,{ mode:'create' }),/changed/)
  assert.equal(store.item(db.id,row!.id)?.title,'Changed elsewhere')
})

test('an unmounted assistant closes a delayed recording request and ignores its callbacks', async () => {
  const events: string[] = []
  const pending = Promise.withResolvers<void>()
  const r = recording({
    async status() { return { ready:true,model:'test',language:null } },
    async start(opts) {
      await pending.promise
      opts.onText('too late','mic')
      return { async pause() {}, async resume() {}, async stop() { events.push('stopped') } }
    },
  },s => events.push(s),e => events.push(String(e)))
  const starting = r.start(false)
  r.dispose()
  pending.resolve()
  await starting
  assert.deepEqual(events,['stopped'])
  assert.equal(r.active.value,false)
  assert.equal(r.pending.value,false)
})

test('voice failures leave earlier text editable and permit a fresh recording', async () => {
  const events: string[] = []
  let current!: Parameters<MangoPluginApi['voice']['start']>[0]
  let calls = 0
  const r = recording({
    async status() { return { ready:true,model:'test',language:null } },
    async start(opts) {
      if (!calls++) throw Error('Permission denied')
      current = opts
      return { async pause() {}, async resume() {}, async stop() { events.push('stopped') } }
    },
  },s => events.push(s),e => events.push(String(e)))
  await r.start(true)
  assert.equal(r.pending.value,false)
  await r.start(true)
  current.onText('kept','mic')
  current.onError('Device disconnected')
  current.onText('late','mic')
  assert.equal(r.active.value,false)
  await r.start(true)
  r.dispose()
  current.onText('late','mic')
  assert.deepEqual(events,['Error: Permission denied','kept','Device disconnected','stopped'])
})

test('preflight checks the snapshot again and removes encoded files from each input', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const body = '![image](DATA:image/png;base64,privateBytes) [file](attachment:memo,privateBytes)'
  const page = store.createCollection({ name:'Page', page:{ body }, workspace:{ kind:'page' } })!
  await store.flush()
  const ctx = await contextFor(store,{kind:'page',collectionId:page.id})
  await verifyContext(store,ctx)
  assert.doesNotMatch(instructions(ctx,'review','file:///privateBytes','',[{name:'note',text:body}]),/privateBytes/)
  const start = body.indexOf('privateBytes')
  await assert.rejects(() => contextFor(store,{kind:'page',collectionId:page.id,selection:{start,end:start+7,text:'private'}}),/outside/)
  store.updateItem(page.id,ctx.document!.id,{body:'A newer version'})
  await assert.rejects(() => verifyContext(store,ctx),/changed/)
})

test('browser mock exercises the same reply contract for selection, transcript, database and folder', () => {
  const simulate = (ctx:Context,q:string,source='') => parseDraft(mockPluginQuestion(instructions(ctx,q,source,'')),ctx)
  assert.match(simulate({...fresh,data:{selection:'Text'}},'Rewrite').body!,/Text/)
  assert.match(simulate(fresh,'Recap','Discussion').tables[0]!.rows[0]!.title,/Discussion/)
  assert.equal(simulate(fresh,'Create database').body,undefined)
  assert.match(simulate({...fresh,data:{folder:'Home',titles:['Launch']}},'Overview').body!,/Launch/)
  assert.match(simulate({...fresh,data:{database:'Tasks',rows:[{title:'Analyze'}]}},'Summarize').body!,/Analyze/)
})

test('a board resolves the exact status field, including one created in the same preview', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({ name:'Development' })!
  await store.flush()
  const ctx = await contextFor(store,{kind:'database',collectionId:db.id})
  const draft = parseDraft(mockPluginQuestion(instructions(ctx,'Create a board grouped by development status','','')),ctx)
  draft.changes!.columns[0]!.include = false
  assert.throws(() => plan(store,ctx,draft,{mode:'create'}),/included/)
  draft.changes!.columns[0]!.include = true
  const result = plan(store,ctx,draft,{mode:'create'})
  assert.equal(await store.applyPlan(result.ops,'add board'),true)
  const updated = store.collection(db.id)!
  assert.equal(updated.views.length,2)
  assert.equal(updated.views[1]!.type,'board')
  assert.equal(updated.views[1]!.groupBy,updated.properties[0]!.id)
  const latest = await contextFor(store,ctx.target)
  const second = parseDraft(mockPluginQuestion(instructions(latest,'Create a second board','','')),latest)
  assert.equal(second.changes!.columns.length,0)
  assert.equal(second.changes!.views[0]!.groupBy,'Development status')
  for (const bad of [{type:'board',groupBy:'Missing'},{type:'code'},{type:'board',groupBy:updated.properties[0]!.id}]) {
    assert.throws(() => parseDraft(JSON.stringify({ title:'x', changes:{ views:[{name:'View',...bad}] } }),latest))
  }
  store.undo()
  assert.equal(store.collection(db.id)!.views.length,1)
  await store.flush()
})

test('personal assignments require explicit consent and exact known names, never supplied IDs', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({name:'Development'})!
  const property = store.addProperty(db.id,{name:'Owner',type:'person'})!
  const id = store.addLocalPerson(db.id,property.id,'Lee')!
  await store.flush()
  const target = {kind:'database' as const,collectionId:db.id}
  const before = await contextFor(store,target)
  assert.doesNotMatch(instructions(before,'Create tasks','',''),/Lee/)
  const reply = (name:string) => JSON.stringify({title:'Tasks',changes:{rows:[{title:'Follow up',values:{Owner:name}}]}})
  assert.throws(() => parseDraft(reply('Lee'),before),/exact name/)
  const ctx = await contextFor(store,target,true)
  const question = instructions(ctx,'Create tasks','Lee will write the test.','')
  assert.match(question,/Lee/)
  assert.ok(!question.includes(id))
  for (const bad of [id,'lee','Unknown']) assert.throws(() => parseDraft(reply(bad),ctx))
  const draft = parseDraft(mockPluginQuestion(question),ctx)
  const result = plan(store,ctx,draft,{mode:'create'})
  await store.applyPlan(result.ops,'tasks')
  assert.deepEqual(store.items(db.id).items[0]!.values[property.id],[id])
})

test('ambiguous and inactive server names cannot authorize assignment', async t => {
  const store = workspace()
  t.after(() => store.dispose())
  await store.load()
  const db = store.createCollection({ name:'Development' })!
  const property = store.addProperty(db.id,{name:'Owner',type:'person'})!
  await store.flush()
  const server = {
    ...store,
    placeOf: () => 'remote',
    people: () => ({ me:null,all:[
      {id:'per_a',name:'Avery',active:true},{id:'per_b',name:'Avery',active:true},
      {id:'per_c',name:'Chris',active:false},{id:'per_d',name:'Dana',active:true},
    ] }),
  }
  assert.deepEqual(assignees(server,store.collection(db.id)!)[property.id],[{id:'per_d',name:'Dana'}])
})
