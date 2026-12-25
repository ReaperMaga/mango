/** The Orchestrator's words from any `t` (`app/utils/runWords.ts`): what the desktop and the phone both read out. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { i18n } from '../app/i18n/index.ts'
import type { Thread } from '../app/types/chat.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import { graphScenarios, mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { findSteps } from '../app/utils/runFind.ts'
import { placeShots, runSteps } from '../app/utils/runSteps.ts'
import { runStepWords, runWords, stepRipeness, type RunLookup } from '../app/utils/runWords.ts'
import { capturesOf } from '../app/utils/runWorkspace.ts'

const translate = i18n.global.t as unknown as (key: string, values: object, count?: number) => string
const t: RunLookup = (key, values = {}, count) => (count === undefined ? translate(key, values) : translate(key, values, count))
const wordsOf = (run: Orchestration, chatOf: (run: Orchestration, persona: string) => Thread | null = () => null) => {
  const { graph, live } = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const steps = runSteps(run, graph, live)
  const words = runWords({ t, modelLabel: (agent, model) => `${agent}/${model}` })
  const data = { run, steps, taken: placeShots(steps, capturesOf(run)) }
  return { graph, steps, words, step: runStepWords({ t, words, source: () => data, chatOf }) }
}
/** A key nothing was found for reads as itself. */
const rawKey = /\b(?:teamUI|runUI|graphUI|setupUI|orchestrator|common)\.[\w-]/

for (const locale of ['en', 'de', 'ru'] as const) {
  test(`every step of every kind of run has a name and words in ${locale}`, () => {
    i18n.global.locale.value = locale
    try {
      for (const scenario of graphScenarios) {
        const { graph, steps, step, words } = wordsOf(mockRunGraph(scenario))
        const said: string[] = [step.endSays()]
        for (const s of steps.all.values()) {
          assert.ok(step.title(s).trim(), `${scenario}: ${s.id} has no name`)
          said.push(step.title(s), step.fullTitle(s), step.reason(s), ...step.says(s).map(x => x.text))
        }
        for (const p of steps.phases) said.push(words.phaseName(p), step.phaseSays(p).text)
        said.push(...graph.nodes.map(step.textOf))
        for (const text of said) assert.doesNotMatch(text, rawKey, scenario)
      }
    } finally { i18n.global.locale.value = 'en' }
  })
}

test('counts pick their plural and models their label', () => {
  const { words, steps, step } = wordsOf(mockRunGraph('review-loop'))
  const fix = [...steps.all.values()].find(s => s.kind === 'fix' && s.findings.length)!
  const n = fix.findings.length
  assert.equal(step.title(fix), n === 1 ? 'Fix 1 finding' : `Fix ${n} findings`)
  assert.equal(step.title({ ...fix, findings: fix.findings.slice(0, 1) }), 'Fix 1 finding')
  assert.equal(words.modelText('claude', 'default', null), 'Default')
  assert.equal(words.modelText('codex', 'gpt-5.5', null), 'codex/gpt-5.5')
})

test('what an agent does now is read from the chat it is given', () => {
  const run = mockRunGraph('parallel')
  const chat = { id: 'c', status: 'running', messages: [{ role: 'agent', parts: [{ type: 'tool', tool: 'edit', target: '/app/src/export.ts', status: 'running' }] }] } as unknown as Thread
  const asked: string[] = []
  const { steps, step } = wordsOf(run, (_, persona) => { asked.push(persona); return chat })
  const busy = [...steps.all.values()].find(s => s.state === 'run' && step.doer(s))!
  assert.equal(step.doing(busy), t('runUI.editing', { name: 'export.ts' }))
  assert.deepEqual(asked, [step.doer(busy)])
  assert.equal(stepRipeness(busy.state), 'running')
})

test('finding reads the words shown, masked', () => {
  const run = mockRunGraph('review-loop')
  const phase = run.phases[0]!
  phase.tasks![0]!.title = 'Encode rows. The password was TASKCANARY'
  for (const f of phase.rounds.flatMap(r => r.reviews.flatMap(v => v.findings))) f.title = 'Quotes. DB_SECRET=FINDINGCANARY'
  const { graph, steps, step } = wordsOf(run)
  assert.ok(findSteps(graph, steps, 'encode rows', step.textOf).length)
  assert.ok(findSteps(graph, steps, 'quotes', step.textOf).length)
  assert.doesNotMatch(graph.nodes.map(step.textOf).join('\n'), /CANARY/)
})

test('the logic stays plain TypeScript and masks what it names', () => {
  const source = readFileSync(new URL('../app/utils/runWords.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /from '(?:vue|pinia|lucide|@tauri|~)/)
  assert.match(source, /scrubText\(personaName\(p\), 120\)/)
  assert.match(source, /graphTitle\(d\.question\)/)
})

test('a worker nobody named is called in the language shown only where the caller asks for it', () => {
  i18n.global.locale.value = 'de'
  try {
    const options = { t, modelLabel: () => '' }
    const own = runWords({ ...options, workerName: n => t('teamUI.set.worker', { n }) })
    assert.equal(own.personaName({ name: 'Worker 2' }), 'Mitarbeiter 2')
    assert.equal(own.personaName({ name: 'Worker 2 for the API' }), 'Worker 2 for the API')
    assert.equal(runWords(options).personaName({ name: 'Worker 2' }), 'Worker 2')
  } finally {
    i18n.global.locale.value = 'en'
  }
})
