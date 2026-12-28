/** Browser only. Exercise Planner's actual draft parser and review UI without a model or network call. */
export function mockPluginQuestion(prompt: string) {
  const fallback = 'Simulated reply. No model was contacted.'
  if (!prompt.startsWith('Draft Planner content')) return fallback
  let input: {
    request: string
    context: { title?: string; selection?: string; body?: string; folder?: string; titles?: string[]; database?: string; columns?: { name:string; type:string; options:string[] }[]; rows?: { title: string }[] }
    transcript?: string
    attachments?: { text: string }[]
  }
  try { input = JSON.parse(prompt.split('\nUser input:\n').at(-1)!) }
  catch { return fallback }
  if (typeof input?.request !== 'string' || !input.context) return fallback
  const { context: c, request: q } = input
  const clean = (s: unknown) => String(s ?? '').replace(/[\x00-\x1f<>!#\[\]]/g, ' ').replace(/planner\s*:/gi, '').replace(/\s+/g,' ').trim().slice(0,120)
  const topic = clean(q).slice(0,72)
  const title = 'Simulated · ' + topic
  const rows = Array.isArray(c.rows) ? c.rows.slice(0,8).map(r => clean(r?.title)).filter(Boolean) : []
  if (c.database !== undefined && !/summari[sz]|overview|report/i.test(q)) {
    const fields = Array.isArray(c.columns) ? c.columns : []
    if (/\bboard\b/i.test(q)) {
      const field = fields.find(f => f?.type === 'status' || (f?.type === 'select' && /status/i.test(f.name)))
      const groupBy = field?.name || 'Development status'
      const columns = field ? [] : [{ name:groupBy, type:'status', options:['Planned','In progress','Done'] }]
      return JSON.stringify({ title, changes:{ columns, views:[{ name:'Development board', type:'board', groupBy }] } })
    }
    const owner = fields.find(f => f?.type === 'person' && Array.isArray(f.options))
    const person = owner?.options.find(name => (q + ' ' + input.transcript).includes(name))
    const values = owner && person ? { [owner.name]:person } : undefined
    const count = /three|3/.test(q) ? 3 : 1
    const changes = /rename|update|rewrite/i.test(q) && rows.length
      ? rows.map((name,i) => ({ index:i + 1, title:'Review ' + name, values }))
      : Array.from({ length:count }, (_,i) => ({ title:(clean(input.transcript) || topic) + ' · ' + (i+1), values }))
    return JSON.stringify({ title, changes:{ rows:changes } })
  }
  const excerpt = clean(input.transcript || c.selection || c.body || input.attachments?.[0]?.text)
  const note = 'Simulated reply. No model was contacted, so its text says nothing about your work.'
  if (c.selection && !input.transcript) return JSON.stringify({ title, note, blocks:['Simulated revision · ' + excerpt] })
  const titles = Array.isArray(c.titles) ? c.titles.slice(0,8).map(clean) : rows
  const name = input.transcript ? 'Follow-up tasks' : 'Tasks'
  const withTable = !!input.transcript || /table|database|linked|plan|brief|document/i.test(q)
  // One of every block a page has, as a model would write them.
  const blocks = [
    excerpt || 'This simulated page shows how a draft is laid out. It opens with a short paragraph that says what it is about.',
    '## ' + clean(c.folder || c.database || c.title || topic),
    ...titles.map(s => '- ' + s),
    'A section explains itself in **whole sentences**. Lists are for items of a kind, with `code` where it is code.',
    '### Goals',
    '- **Clear:** a reader finds each part by its heading.\n- **Complete:** nothing is left as a placeholder.\n  - Details stand under what they belong to.',
    '```planner-callout Before you start\nA callout holds the one thing a reader must not miss.\n```',
    '### Steps', '1. Write the draft.', '2. Read it as a page.', '3. Create it.',
    '## Options',
    '| Option | Good for | Cost |\n| --- | --- | ---: |\n| Small | Trying the idea out | 1 day |\n| Full | Everything on this page | 1 week |',
    '> A quote keeps the words of whoever said them.',
    '```planner-toggle Why these options\nA toggle folds away what only some readers need.\n```',
    '```ts\nconst ready = page.blocks.every(block => block.reviewed)\n```',
    '## Next steps',
    ...(withTable ? [{ database: name }] : []),
    '- [ ] Review ' + topic, '- [ ] Share the page', '- [x] Draft it',
  ]
  const table = {
    name,
    columns:[{ name:'Done',type:'checkbox' }],
    rows:[{ title:'Review ' + (excerpt || topic), values:{ Done:false } }, { title:'Share the page', values:{ Done:false } }],
  }
  if (/\bboard\b/i.test(q)) return JSON.stringify({ title, tables:[{
    name:topic, columns:[{name:'Status',type:'status',options:['Planned','In progress','Done']}],
    views:[{ name:'Board',type:'board',groupBy:'Status' }],
  }] })
  return JSON.stringify({ title, note, blocks: /database/i.test(q) && !/linked|page/i.test(q) ? [] : blocks, tables:withTable ? [table] : [] })
}
