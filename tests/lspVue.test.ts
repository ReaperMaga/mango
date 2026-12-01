/**
 * Vue files' two language servers (app/lsp/vue.ts): the Vue server's requests carried to the
 * TypeScript server and always answered, and what the session gives the bridge. Plain Node:
 *
 *   node --test tests/lspVue.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALSO_SERVED, forwardTsserver, parseTsserverRequest, type BridgeSession } from '../app/lsp/vue.ts'
import { Session, initializationOptions, type Connection } from '../app/lsp/session.ts'
import { PROFILES } from '../app/lsp/languages.ts'

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

test('the Vue server\'s requests, as it sends them, and nothing else', () => {
  const args = { file: 'C:/app/src/App.vue', needFileNameList: false }
  assert.deepEqual(parseTsserverRequest([[3, '_vue:projectInfo', args]]), { id: 3, command: '_vue:projectInfo', args })
  // Without the protocol's wrapping too.
  assert.deepEqual(parseTsserverRequest([4, '_vue:getComponentNames', ['C:/app/src/App.vue']]), { id: 4, command: '_vue:getComponentNames', args: ['C:/app/src/App.vue'] })
  assert.deepEqual(parseTsserverRequest([[5, '_vue:documentHighlights-full']]), { id: 5, command: '_vue:documentHighlights-full', args: undefined })
  for (const bad of [null, {}, [], [[]], [['1', '_vue:x', {}]], [[1.5, '_vue:x', {}]], [[1, 'projectInfo', {}]], [[1, 'exit', {}]], [[1, '_vue:', {}]], [[1, '_vue:a b', {}]], [[1, `_vue:${'x'.repeat(65)}`, {}]]]) {
    assert.equal(parseTsserverRequest(bad), null, JSON.stringify(bad))
  }
  assert.equal(ALSO_SERVED.vue, 'typescript')
  assert.ok(PROFILES.vue)
})

function fakeTs(options: { ready?: boolean; answer?: unknown; fail?: boolean } = {}) {
  const asked: Array<{ method: string; params: any }> = []
  const ts: BridgeSession = {
    notify() {},
    whenReady: async () => options.ready ?? true,
    async send<T>(method: string, params: unknown) {
      asked.push({ method, params })
      if (options.fail) throw new Error('gone')
      return (options.answer ?? null) as T
    },
  }
  return { ts, asked }
}

function fakeVue() {
  const told: Array<[string, unknown]> = []
  return { vue: { notify: (method: string, params: unknown) => told.push([method, params]) }, told }
}

test('a request goes to the TypeScript server as tsserverRequest, and its body comes back', async () => {
  const { ts, asked } = fakeTs({ answer: { seq: 9, type: 'response', success: true, body: { configFileName: 'C:/app/tsconfig.json' } } })
  const { vue, told } = fakeVue()
  await forwardTsserver(vue, () => ts, [[7, '_vue:projectInfo', { file: 'C:/app/App.vue' }]])
  assert.deepEqual(asked, [{ method: 'workspace/executeCommand', params: { command: 'typescript.tsserverRequest', arguments: ['_vue:projectInfo', { file: 'C:/app/App.vue' }] } }])
  assert.deepEqual(told, [['tsserver/response', [[7, { configFileName: 'C:/app/tsconfig.json' }]]]])
})

test('every request is answered, with null where nothing could', async () => {
  const cases: Array<[string, () => BridgeSession | null]> = [
    ['no TypeScript server', () => null],
    ['not ready in time', () => fakeTs({ ready: false }).ts],
    ['it failed', () => fakeTs({ fail: true }).ts],
    ['no answer', () => fakeTs({ answer: null }).ts],
    ['an answer without a body', () => fakeTs({ answer: { success: false } }).ts],
    ['finding it threw', () => { throw new Error('no pool') }],
  ]
  for (const [what, typescript] of cases) {
    const { vue, told } = fakeVue()
    await forwardTsserver(vue, typescript, [[1, '_vue:getComponentNames', ['C:/app/App.vue']]])
    assert.deepEqual(told, [['tsserver/response', [[1, null]]]], what)
  }
  // A command that is not carried still gets its answer: the Vue server would wait on it forever.
  const { ts, asked } = fakeTs()
  const { vue, told } = fakeVue()
  await forwardTsserver(vue, () => ts, [[2, 'reloadProjects', {}]])
  assert.deepEqual(asked, [])
  assert.deepEqual(told, [['tsserver/response', [[2, null]]]])
  const silent = fakeVue()
  await forwardTsserver(silent.vue, () => ts, 'nonsense')
  assert.deepEqual(silent.told, [], 'nothing to answer')
})

/* ---------- what the session gives the bridge */

function session(options: { initializationOptions?: Record<string, unknown>; notification?: (method: string, params: unknown) => void; refuse?: boolean } = {}) {
  const sent: any[] = []
  let receive!: (m: object) => void
  let release!: () => void
  const started = new Promise<void>(resolve => (release = resolve))
  const s = new Session({
    name: 'pretend',
    profile: PROFILES.typescript,
    backoff: [],
    changed() {},
    diagnostics() {},
    notification: options.notification,
    async connect(handlers): Promise<Connection> {
      if (options.refuse) throw new Error('not installed')
      await started
      receive = m => handlers.message(JSON.stringify({ jsonrpc: '2.0', ...m }))
      return {
        root: '/work/app',
        pid: 1,
        initializationOptions: options.initializationOptions,
        kill() {},
        send(text) {
          const m = JSON.parse(text)
          sent.push(m)
          if (m.method === 'initialize') queueMicrotask(() => receive({ id: m.id, result: { capabilities: { hoverProvider: true } } }))
        },
      }
    },
  })
  return { s, sent, release, receive: (m: object) => receive(m) }
}

test('the backend\'s plugins join the profile\'s initialization options', async () => {
  const plugins = [{ name: '@vue/typescript-plugin', location: '/usr/lib/node_modules/@vue/language-server', languages: ['vue'] }]
  const { s, sent, release } = session({ initializationOptions: { plugins } })
  release()
  await s.start()
  const init = sent.find(m => m.method === 'initialize').params.initializationOptions
  assert.deepEqual(init.plugins, plugins)
  assert.equal(init.hostInfo, 'mango')
  assert.equal(init.disableAutomaticTypingAcquisition, true)
  await s.stop(true)

  assert.equal(initializationOptions(PROFILES.typescript.initializationOptions, undefined), PROFILES.typescript.initializationOptions)
  assert.equal(initializationOptions(undefined, {}), undefined)
  assert.deepEqual(initializationOptions(undefined, { plugins: [] }), { plugins: [] })
})

test('waiting for a session: ready at once, once started, or not at all', async () => {
  const { s, release } = session()
  assert.equal(await s.whenReady(5000), false, 'not started')
  const starting = s.start()
  const early = s.whenReady(5000)
  release()
  await starting
  assert.equal(await early, true, 'starting is waited out')
  assert.equal(await s.whenReady(0), true, 'already ready')
  await s.stop(true)
  assert.equal(await s.whenReady(5000), false, 'stopped')

  const slow = session()
  void slow.s.start()
  assert.equal(await slow.s.whenReady(20), false, 'not in time')
  slow.release()
  await tick(10)
  await slow.s.stop(true)

  const refused = session({ refuse: true })
  const waiting = refused.s.whenReady(5000)
  await refused.s.start()
  assert.equal(await waiting, false, 'it could not start')
})

test('a server\'s own notifications reach the host; the protocol\'s do not', async () => {
  const heard: Array<[string, unknown]> = []
  const { s, sent, release, receive } = session({ notification: (method, params) => heard.push([method, params]) })
  s.notify('tsserver/response', [[1, null]])
  release()
  await s.start()
  receive({ method: 'tsserver/request', params: [[1, '_vue:projectInfo', {}]] })
  receive({ method: '$/progress', params: { token: 'x', value: { kind: 'begin', title: 'Loading' } } })
  receive({ method: 'textDocument/publishDiagnostics', params: { uri: 'file:///work/app/a.ts', diagnostics: [] } })
  assert.deepEqual(heard, [['tsserver/request', [[1, '_vue:projectInfo', {}]]]])
  s.notify('tsserver/response', [[1, { ok: true }]])
  const notes = sent.filter(m => m.method === 'tsserver/response')
  assert.deepEqual(notes.map(m => m.params), [[[1, { ok: true }]]], 'not before it was ready')
  await s.stop(true)
})
