import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { graphNote, graphTitle, projectRun } from '../app/utils/runGraph.ts'
import { sliceRunTitle } from '../app/utils/projectRun.ts'
import { redactCredentials } from '../app/utils/runRedaction.ts'
import { graphDetailLimits } from '../app/types/runGraph.ts'
import { runHeader } from '../app/utils/orchestratorView.ts'
import { dockNote } from '../app/utils/runDock.ts'
import { runSteps } from '../app/utils/runSteps.ts'
import { capturesOf } from '../app/utils/runWorkspace.ts'
import type { Attachment } from '../app/types/chat.ts'
import type { Evidence } from '../app/types/orchestration.ts'

test('workspace titles and fallback text use the same masked labels as graph nodes before truncating', () => {
  const run = mockRunGraph('historical')
  const phase = run.phases[0]!
  for (const title of ['The password was TITLECANARY', '']) {
    run.title = title
    run.goal = 'Пароль: GOALCANARY'
    phase.title = 'A'.repeat(graphDetailLimits.titleChars - 18) + ' Passwort: PHASECANARY'
    const before = JSON.stringify(run)
    const { graph } = projectRun(run, { now: null, freshness: 'local', observedAt: null })
    const value = graphTitle(run.title)
    const placeholder = graphTitle(runHeader(run).title)
    const label = graphTitle(phase.title)
    assert.equal(graph.nodes.find(n => n.kind === 'goal')?.title, value || placeholder)
    assert.equal(graph.nodes.find(n => n.kind === 'phase')?.title, label)
    assert.ok(!/TITLECAN|GOALCAN|PHASE/.test(value + placeholder + label))
    assert.equal(JSON.stringify(run), before)
  }
})

test('a multiline disclosure is masked before extracting a fallback heading', () => {
  const run = mockRunGraph('historical')
  run.title = ''
  run.goal = 'Use SYNTHETICCANARY\nas the password'
  const { graph } = projectRun(run, { now: null, freshness: 'local', observedAt: null })
  assert.doesNotMatch(JSON.stringify([runHeader(run), graph.nodes]), /SYNTHETICCANARY/)
})

const component = (name: string) => readFileSync(new URL('../app/components/orchestrator/Orchestrator' + name + '.vue', import.meta.url), 'utf8')
const code = (path: string) => readFileSync(new URL('../app/' + path, import.meta.url), 'utf8')
/** What a view draws: its template, or a script where it builds text. */
const template = (source: string) => source.slice(source.indexOf('<template>'), source.lastIndexOf('</template>'))

test('what the steps are called and who does them comes masked, before any view shows it', () => {
  const run = mockRunGraph('review-loop')
  const phase = run.phases[0]!
  phase.title = 'Export. Passwort: PHASECANARY'
  phase.tasks![0]!.title = 'Encode rows. The password was TASKCANARY'
  for (const f of phase.rounds.flatMap(r => r.reviews.flatMap(v => v.findings))) f.title = 'Quotes. DB_SECRET=FINDINGCANARY'
  const before = JSON.stringify(run)
  const { graph, live } = projectRun(run, { now: null, freshness: 'local', observedAt: null })
  const steps = runSteps(run, graph, live)
  const shown = JSON.stringify([...steps.all.values(), ...steps.phases].map(x => [x.title, 'findings' in x ? x.findings : null]))
  assert.match(shown, /Encode rows/)
  assert.doesNotMatch(shown, /CANARY/)
  assert.equal(JSON.stringify(run), before)
  const words = code('utils/runWords.ts')
  assert.match(words, /scrubText\(personaName\(p\), 120\)/)
  assert.match(words, /graphTitle\(d\.question\)/)
})

test('finding in a run reads masked words only', () => {
  const find = component('Find')
  assert.doesNotMatch(find, /personaName|\bbrief\b|\.report\b|\.summary\b|\.detail\b/)
  for (const use of find.match(/.{0,20}\b[df]\.(?:question|answer|title)\b/g) ?? []) assert.match(use, /redactCredentials\(|graphTitle\(/)
})

test('a picture is named without what its evidence disclosed', () => {
  const run = mockRunGraph('review-loop')
  const phase = run.phases[0]!
  const file = { id: 'shot', kind: 'image', name: 'a.png', path: 'a.png' } as unknown as Attachment
  phase.evidence = [{ id: 'e', file, summary: 'Sign-in page. password=SHOTCANARY' } as unknown as Evidence]
  const shots = capturesOf(run)
  assert.ok(shots.some(s => /Sign-in page/.test(s.title)))
  assert.doesNotMatch(JSON.stringify(shots.map(s => [s.title, s.group])), /SHOTCANARY/)
})

test('no view of a run draws a title, a report or a question from the record unmasked', () => {
  const raw = /\{\{[^}]*\b(?:phase|task|p|f|d|run|decision)\.(?:title|goal|summary|report|brief|question|answer|detail|notes)\b[^}]*\}\}/g
  for (const name of ['Run', 'Office', 'OfficeTeam', 'RunGraph', 'Step', 'StepPanel', 'PhasePanel', 'RunPanel', 'TeamPanel', 'Timeline', 'Made', 'Viewer', 'Dock', 'Findings',
    'Checks', 'Evidence', 'Outcome', 'Done', 'Decision', 'Plans', 'Log', 'History', 'Answers', 'Changes', 'Note']) {
    for (const use of template(component(name)).match(raw) ?? []) {
      // Their phases and findings are the steps' own, masked above.
      if (['RunGraph', 'Timeline', 'Step'].includes(name) && /\b[pf]\.title\b/.test(use)) continue
      assert.match(use, /graphTitle\(|graphNote\(|redactCredentials\(|scrubText\(/, name + ': ' + use)
    }
  }
  assert.match(component('RunGraph'), /redactCredentials\(run\.goal\)/)
  assert.match(component('RunGraph'), /:text="redactCredentials\(run\.summary!\)"/)
})

test('a failure diagnostic shown with the run passes the privacy boundary, the saved note unchanged (f-mxxsrn314i7k)', () => {
  const view = component('Run')
  assert.match(view, /dockNote\(props\.run/)
  assert.doesNotMatch(view, /noteOf|\.problem|diagnostic/)
  const run = mockRunGraph('historical')
  Object.assign(run, { status: 'failed', note: 'Run failed. password=NOTECANARY', tracker: { kind: 'github', problem: 'gh failed. password=TRACKERCANARY' } })
  delete run.archived
  delete run.noteCode
  delete run.outcome
  const saved = JSON.stringify(run)
  const shown = dockNote(run, null, key => key)
  assert.match(shown, /Run failed\.[\s\S]*gh failed\./)
  assert.doesNotMatch(shown, /CANARY/)
  assert.equal(JSON.stringify(run), saved)
  assert.equal(graphNote('Run failed. password=FAKEERROR at step 2')!.includes('FAKEERROR'), false)
  assert.match(graphNote('Run failed. password=FAKEERROR at step 2')!, /^Run failed\./)
  assert.equal(graphNote(null), null)
})

test('the sidebar beside Graph shows no authentication header from the title or goal (f-mxxsrn313mag)', () => {
  const source = (file: string) => readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8')
  // The run's one row shows only what `runLine` made: nothing a person or an agent wrote comes from the run itself.
  const sidebar = source('components/AppSidebarOrchestrator.vue')
  assert.match(sidebar, /const run = computed\(\(\) => listed\.value && runLine\(/)
  assert.doesNotMatch(sidebar, /personaName|\.goal|at\.run\.title|titleOf/)
  // And `runLine` names a run of either kind only redacted.
  const lines = source('composables/projectRun.ts')
  for (const use of lines.match(/.{0,18}(?:titleOf\(run\)|runHeader\(run\)\.title)/g) ?? []) assert.match(use, /redactCredentials\((?:titleOf\(run\)|runHeader\(run\)\.title)/)
  assert.doesNotMatch(lines, /run\.(?:title|goal)\b/)
  for (const run of [{ title: 'Authorization: Bearer EXAMPLECANARY', goal: 'Goal' }, { title: '', goal: 'Authorization: Bearer EXAMPLECANARY\nmore' }]) {
    assert.doesNotMatch(sliceRunTitle(run), /EXAMPLECANARY|Bearer/)
  }
  // The title bar's list of what waits, and the decisions behind it.
  for (const file of ['AppActivity.vue', 'orchestrator/OrchestratorInbox.vue']) {
    for (const use of source(`components/${file}`).match(/.{0,18}titleOf\(run\)/g) ?? []) assert.match(use, /redactCredentials\(titleOf\(run\)/, file)
  }
  const run = mockRunGraph('historical')
  for (const [title, goal] of [['Authorization: Bearer EXAMPLECANARY', 'Goal'], ['', 'Authorization: Bearer EXAMPLECANARY\nmore']]) {
    run.title = title!
    run.goal = goal!
    const shown = redactCredentials(runHeader(run).title)
    assert.doesNotMatch(shown, /EXAMPLECANARY|Bearer/)
  }
})
