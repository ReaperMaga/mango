/**
 * Reusing observed checks (`app/utils/runEvidence.ts`): which observations may be offered, when they match, what a job
 * is told, and when a duplicate counts as avoided; then the coordinator with a workspace driver that answers identities.
 *
 *   node --test tests/runEvidence.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter } from '../app/agents/types.ts'
import type { Message } from '../app/types/chat.ts'
import type { Evidence, Orchestration, Phase } from '../app/types/orchestration.ts'
import { avoidedChecks, matchingEvidence, observedResults, reusableEvidence, reusedResults, reuseNote, verifyCommands } from '../app/utils/runEvidence.ts'
import { recordEvidence } from '../app/utils/runDecisions.ts'
import { newOrchestration, newPersona, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { previewWorkspace, type WorkspaceDriver } from '../app/utils/workerWorktrees.ts'
import { ENVIRONMENT, startCoordinator } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'

const F1 = '1'.repeat(64)
const F2 = '2'.repeat(64)
let n = 0
function obs(over: Partial<Evidence> = {}, observation: Partial<NonNullable<Evidence['observation']>> | null = {}): Evidence {
  return {
    id: 'e' + ++n, actor: 'lead', at: 1_700_000_000_000, source: 'tool', revision: 0, summary: 'ok', command: 'pnpm test', exit: 0,
    ...(observation ? { observation: { attempt: 'tool' + n, state: 'exited', fingerprint: F1, durationMs: 4200, ...observation } as Evidence['observation'] } : {}),
    ...over,
  }
}
const phase = (...evidence: Evidence[]): Pick<Phase, 'evidence' | 'revision'> => ({ evidence, revision: 0 })

test('only a finished, exited, identified, current pass may be offered', () => {
  assert.equal(reusableEvidence(phase(obs())).length, 1)
  for (const [why, e] of [
    ['failed', obs({ exit: 1 })],
    ['interrupted', obs({ exit: undefined }, { state: 'interrupted' })],
    ['unknown exit', obs({ exit: undefined }, { state: 'unknown' })],
    ['no identity', obs({}, { fingerprint: undefined })],
    ['no observation (older record)', obs({}, null)],
    ['stale', obs({ stale: true })],
    ['older revision', obs({ revision: -1 })],
    ['prose', obs({ source: 'agent' })],
    ['cut short', obs({ summary: 'in background' })],
    ['watch mode', obs({ command: 'pnpm test --watch' })],
  ] as const) assert.deepEqual(reusableEvidence(phase(e)), [], why)
})

test('a later failure or an unidentified rerun of the command withdraws an earlier pass', () => {
  assert.deepEqual(reusableEvidence(phase(obs(), obs({ exit: 2 }))), [])
  assert.deepEqual(reusableEvidence(phase(obs(), obs({}, { fingerprint: undefined }))), [])
  const later = obs({}, { fingerprint: F2 })
  assert.deepEqual(reusableEvidence(phase(obs(), later)), [later])
  // Other commands stand on their own.
  assert.equal(reusableEvidence(phase(obs(), obs({ command: 'cargo test', exit: 1 }))).length, 1)
})

test('a candidate matches only the same identity for the same command; unknown inputs match nothing', () => {
  const e = obs()
  assert.deepEqual(matchingEvidence([e], { 'pnpm test': F1 }), [e])
  assert.deepEqual(matchingEvidence([e], { 'pnpm test': F2 }), [], 'changed input')
  assert.deepEqual(matchingEvidence([e], {}), [], 'no identity now')
  assert.deepEqual(matchingEvidence([e], undefined), [], 'no answer')
  assert.deepEqual(matchingEvidence([e], { 'cargo test': F1 }), [], 'another command')
  assert.deepEqual(verifyCommands([e, obs()], [{ command: 'cargo test' }, {}]), ['pnpm test', 'cargo test'])
})

test('the note names the command, who ran it and when; reviewers may reproduce', () => {
  const e = obs()
  const job = reuseNote([e], () => 'Lead', false)
  assert.match(job, /`pnpm test` exited 0 \(run by Lead at 2023-11-14T22:13:20.000Z, took 4 s\)/)
  assert.match(job, /need not run them again/)
  assert.match(reuseNote([e], () => 'Lead', true), /reproduce any of them independently/)
  assert.equal(reuseNote([], () => 'Lead', false), '')
})

const turn = (...commands: string[]): Message[] => [{ id: 'm', role: 'agent', createdAt: 0,
  parts: commands.map((target, i) => ({ type: 'tool', id: 'c' + i, tool: 'bash', target, status: 'ok', exitCode: 0 })) }] as Message[]

test('observed checks carry their identity only when proven; the tool call names the observation', () => {
  const [a, b] = observedResults([
    { criterion: '', command: 'pnpm test', exit: 0, summary: 'ok', durationMs: 10, tool: 'call_1' },
    { criterion: '', command: 'cargo test', exit: 1, summary: 'failed', tool: 'not valid!' },
  ], { 'pnpm test': F1 })
  assert.deepEqual(a!.observation, { attempt: 'call_1', state: 'exited', durationMs: 10, fingerprint: F1 })
  assert.equal(b!.observation!.fingerprint, undefined)
  assert.match(b!.observation!.attempt, /^tool-/)
  assert.deepEqual(Object.keys(a!).sort(), ['command', 'criterion', 'exit', 'observation', 'summary'], 'nothing else reaches the record')
})

test('a duplicate counts as avoided only when the job did not run it and the content is still the same', () => {
  const e = obs({ criterion: 'c1' })
  assert.equal(reusedResults([e], turn('pnpm lint'), { 'pnpm test': F1 }).length, 1)
  assert.equal(reusedResults([e], turn('pnpm test'), { 'pnpm test': F1 }).length, 0, 'it ran again: no reuse')
  assert.equal(reusedResults([e], turn(), { 'pnpm test': F2 }).length, 0, 'the job changed the content')
  assert.equal(reusedResults([e], turn(), undefined).length, 0, 'unknown after the job')
  const [r] = reusedResults([e], turn(), { 'pnpm test': F1 })
  assert.equal(r!.observation!.reusedFrom, e.id)
  assert.equal(r!.criterion, 'c1')
  // A reuse of a reuse points at the original.
  const again = obs({}, { reusedFrom: 'e-original' })
  assert.equal(reusedResults([again], turn(), { 'pnpm test': F1 })[0]!.observation!.reusedFrom, 'e-original')
})

test('recorded reuse passes its test criterion, survives a reload, and is counted', () => {
  const o = newOrchestration('/p', { agent: 'claude', model: 'opus', mode: 'auto' }, 1)
  o.goal = 'x'
  startRun(o, 1)
  o.phases = [{ id: 'p1', title: 'P', goal: 'g', status: 'working', rounds: [], revision: 0,
    criteria: [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'pending' }] } as unknown as Phase]
  const p = o.phases[0]!
  const [first] = observedResults([{ criterion: 'c1', command: 'pnpm test', exit: 0, summary: 'ok', tool: 'call_1' }], { 'pnpm test': F1 })
  recordEvidence(p, { ...first!, criterion: 'c1', actor: 'lead', at: 1, source: 'tool' })
  const [reused] = reusedResults(reusableEvidence(p), turn(), { 'pnpm test': F1 })
  recordEvidence(p, { ...reused!, criterion: 'c1', actor: 'lead', at: 2, source: 'tool' })
  assert.equal(p.criteria![0]!.result, 'passed')
  assert.equal(avoidedChecks(o.phases), 1)
  const back = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(back.phases[0]!.criteria![0]!.result, 'passed')
  assert.equal(avoidedChecks(back.phases), 1)
  assert.equal(back.phases[0]!.evidence!.at(-1)!.observation!.reusedFrom, p.evidence![0]!.id)
})

// ---------- The coordinator: a check in the build, told to the next job on the same content.

const DIR = '/home/agent/work/shop'
test('coordinator: the build\'s check is offered to later jobs on the same content, and a skipped rerun is recorded as reuse', { timeout: 20_000 }, async t => {
  const h = mkdtempSync(join(tmpdir(), 'mango-evidence-'))
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = newOrchestration(`env://@${DIR}`, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('reviewer', { agent: 'claude', model: 'haiku' }), id: 'r0', name: 'Reviewer' })
  o.settings.reviewRounds = 2
  startRun(o, 1000)
  new SharedFolders(h).put('runs', o.id, 0, 1000, JSON.stringify({ mango: 'orchestration', v: 1, driver: ENVIRONMENT, run: o }))
  const prompts: Array<{ job: string | null; prompt: string }> = []
  let built = 0
  const adapter: AgentAdapter = {
    id: 'claude',
    run(r) {
      const job = mockJobOf(r.prompt)
      prompts.push({ job, prompt: r.prompt })
      void (async () => {
        await r.spawn(['-p'], { onLine() {} })
        r.emit({ type: 'session', sessionId: r.sessionId ?? 's-1' })
        // Only the first build runs the check; nobody runs it again.
        if (job === 'build' && !built++) {
          r.emit({ type: 'tool-start', id: 'call_test', tool: 'bash', target: 'pnpm test' })
          r.emit({ type: 'tool-end', id: 'call_test', status: 'ok', exitCode: 0, final: true, durationMs: 3000 })
        }
        setTimeout(() => {
          r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
          r.emit({ type: 'turn-end', status: 'done' })
        }, 1)
      })()
      return { respondApproval() {}, interrupt() {} }
    },
  }
  const asked: string[][] = []
  // The content never changes in this run: every identity it is asked for is the same.
  const workspace: WorkspaceDriver = async (request) => {
    if (request.verify) asked.push(request.verify)
    const answer = previewWorkspace(DIR, request)
    return request.verify ? { ...answer, identities: Object.fromEntries(request.verify.map(c => [c, F1])) } : answer
  }
  const end = await startCoordinator({
    runId: o.id, dir: DIR, host: '@', store: diskStore(h, o.id), handoff: { v: 1, providers: {} },
    adapters: { claude: adapter, codex: adapter, opencode: adapter }, workspace,
    spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
    log() {}, controlPollMs: 60_000, aliveMs: 60_000, beatMs: 60_000, chatSaveMs: 5,
  }).done
  const saved = normalizeOrchestration(JSON.parse(readFileSync(join(h, '.local/share/mango/runs', `${o.id}.json`), 'utf8')).run) as Orchestration
  assert.equal(end.end, 'done', saved.note)
  const first = saved.phases[0]!.evidence!.find(e => e.source === 'tool' && !e.observation?.reusedFrom)!
  assert.equal(first.observation!.fingerprint, F1)
  assert.equal(first.observation!.durationMs, 3000)
  const later = prompts.slice(prompts.findIndex(x => x.job === 'build') + 1).filter(x => saved.phases.length && x.prompt.includes('`pnpm test` exited 0'))
  assert.ok(later.length > 0, 'a later job was told')
  assert.ok(later.some(x => x.job === 'review' && /reproduce any of them independently/.test(x.prompt)), 'reviewers may reproduce')
  assert.ok(asked.some(v => v.includes('pnpm test')))
  // Recorded only for jobs whose checks the engine keeps (build, fix), and only when they did not rerun it.
  assert.ok(avoidedChecks(saved.phases) >= 1, JSON.stringify(saved.phases[0]!.evidence))
})
