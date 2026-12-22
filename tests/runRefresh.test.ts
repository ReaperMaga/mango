/**
 * The desktop's Git refreshes after a run's workspace changes (`app/stores/git.ts` `runWorkspace`). The refresh shows the
 * person what changed; the run never waits for it (its next operation reads Git itself), a burst of changes costs one
 * running and one queued read, and the last read starts after the last change finished. The real Git store is loaded with
 * only IPC, Pinia and the files store replaced.
 *
 *   node --test tests/runRefresh.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import type { WorkspaceRequest } from '../app/utils/workerWorktrees.ts'
// The interface strings load with the real Vue before `vue` is replaced below.
import '../app/i18n/index.ts'

/** What the replaced modules reach. */
const bench = {
  log: [] as string[],
  /** Resolves each pending IPC by command. */
  pending: [] as Array<{ command: string; done: (v: unknown) => void; fail: (e: unknown) => void }>,
}
Object.assign(globalThis, { runRefreshBench: bench })

const stub = (code: string) => ({ shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) })
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'pinia') {
      return stub(`export function defineStore(id, def) {
        let s
        return () => {
          if (s) return s
          s = def.state()
          for (const [k, g] of Object.entries(def.getters ?? {})) Object.defineProperty(s, k, { get: () => g.call(s, s) })
          for (const [k, f] of Object.entries(def.actions ?? {})) s[k] = (...a) => f.apply(s, a)
          return s
        }
      }`)
    }
    if (name === 'vue') return stub('export const markRaw = x => x')
    if (name === '~/composables/useBackend') {
      return stub(`export const call = (command, args) => new Promise((done, fail) => {
        const b = globalThis.runRefreshBench
        b.log.push('start ' + command + (args?.request ? ' ' + args.request.op : ''))
        b.pending.push({ command, done: v => { b.log.push('end ' + command + (args?.request ? ' ' + args.request.op : '')); done(v) }, fail })
      })`)
    }
    if (name === '~/stores/files') {
      return stub(`export const useFiles = () => ({ aroundRead: (_p, work) => work(), aroundChange: (_p, work) => work() })`)
    }
    if (name === '~/stores/workspace') return stub('export const useWorkspace = () => ({ openProjects: [] })')
    if (name === '~/i18n') return next(new URL('../app/i18n/index.ts', import.meta.url).href, context)
    if (name.startsWith('~/')) return next(new URL('../app/' + name.slice(2) + '.ts', import.meta.url).href, context)
    return next(name, context)
  },
})
const { useGit } = await import('../app/stores/git.ts')
hooks.deregister()
const git = useGit()

const tick = () => new Promise(r => setImmediate(r))
/** Answers the oldest pending call of `command` (a status read says: not a repository, so it ends there). */
async function answer(command: string, value: unknown = command === 'git_status' ? { isRepo: false, files: [] } : {}) {
  for (let i = 0; i < 50 && !bench.pending.some(p => p.command === command); i++) await tick()
  const at = bench.pending.findIndex(p => p.command === command)
  assert.ok(at >= 0, 'a pending ' + command)
  const [p] = bench.pending.splice(at, 1)
  p!.done(value)
  await tick()
}
async function fail(command: string) {
  for (let i = 0; i < 50 && !bench.pending.some(p => p.command === command); i++) await tick()
  const at = bench.pending.findIndex(p => p.command === command)
  const [p] = bench.pending.splice(at, 1)
  p!.fail(new Error('Integration needs inspection.'))
  await tick()
}
async function settle() {
  // Answer every status read until none is left (queued ones start as the running one ends).
  for (let i = 0; i < 20; i++) {
    await tick()
    if (!bench.pending.some(p => p.command === 'git_status')) {
      await tick()
      if (!bench.pending.some(p => p.command === 'git_status')) return
    }
    await answer('git_status')
  }
}
const reset = () => { bench.log = []; bench.pending = [] }
const request = (op: WorkspaceRequest['op'], task = 't'): WorkspaceRequest => ({ op, run: 'r', phase: 'p', task, writes: ['a'], expectedResult: 'a'.repeat(40) })
/** The operation's answer, or a failure when it waits on something nobody answers (a refresh, here). */
const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('The run waited on the refresh.')), 500))])
const count = (what: string) => bench.log.filter(l => l === what).length

test('an integration answers the run without waiting for the refresh, which still runs after it', async () => {
  reset()
  let answered = false
  const done = git.runWorkspace('/p', ['/p', '/w'], request('integrate'), () => {}).then(() => { answered = true })
  await answer('run_workspace')
  await within(done)
  assert.ok(answered)
  assert.deepEqual(bench.log, ['start run_workspace integrate', 'end run_workspace integrate', 'start git_status'],
    'the status read starts after the change and nobody waits for it')
  await settle()
})

test('a burst of changes costs one running and one queued refresh, the last one started after the last change', async () => {
  reset()
  for (const task of ['a', 'b', 'c']) {
    const done = git.runWorkspace('/p', ['/p'], request('integrate', task), () => {})
    await answer('run_workspace')
    await within(done)
  }
  await settle()
  assert.equal(count('start git_status'), 2)
  const lastChange = bench.log.lastIndexOf('end run_workspace integrate')
  const lastRead = bench.log.lastIndexOf('start git_status')
  assert.ok(lastRead > lastChange, 'the last read began after the last change')
})

test('reads refresh nothing; a failed change is still read again', async () => {
  reset()
  for (const op of ['snapshot', 'collect'] as const) {
    const done = git.runWorkspace('/p', ['/p'], request(op))
    await answer('run_workspace')
    await within(done)
  }
  await settle()
  assert.equal(count('start git_status'), 0)
  const failed = git.runWorkspace('/p', ['/p'], request('integrate'), () => {})
  const refused = assert.rejects(within(failed), /inspection/)
  await fail('run_workspace')
  await refused
  await tick()
  assert.equal(count('start git_status'), 1, 'files may have changed before the failure')
  await settle()
})

test('a refused authorization runs nothing, and a mutation without one is refused', async () => {
  reset()
  await assert.rejects(git.runWorkspace('/p', ['/p'], request('integrate'), () => { throw new Error('Paused') }), /Paused/)
  await assert.rejects(git.runWorkspace('/p', ['/p'], request('open')), /authorization/)
  assert.equal(count('start run_workspace integrate') + count('start run_workspace open'), 0)
  await settle()
})
