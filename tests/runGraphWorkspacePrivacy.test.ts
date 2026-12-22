import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { graphNote, graphTitle, projectRun } from '../app/utils/runGraph.ts'
import { redactCredentials } from '../app/utils/runRedaction.ts'
import { graphDetailLimits } from '../app/types/runGraph.ts'
import { runHeader } from '../app/utils/orchestratorView.ts'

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

test('the run title is read-only and sanitized across the graph header and project sidebar', () => {
  const pane = readFileSync(new URL('../app/components/orchestrator/OrchestratorPane.vue', import.meta.url), 'utf8')
  const sidebar = readFileSync(new URL('../app/components/AppSidebarOrchestrator.vue', import.meta.url), 'utf8')
  assert.match(pane, /inGraph\.value \? graphTitle\(run\.value\?\.title\)/)
  assert.match(pane, /inGraph\.value \? graphTitle\(header\.value\?\.title\)/)
  assert.match(pane, /:readonly="inGraph \|\|/)
  assert.match(pane, /:value="displayedTitle"/)
  for (const attribute of ['placeholder', 'title']) assert.ok(pane.includes(':' + attribute + '="displayedHeading"'))
  assert.match(sidebar, /redactCredentials\(runHeader\(run.value\).title\)/)
})

test('phase navigation shares its graph-only display label across button name, tooltip and compact selector', () => {
  const overview = readFileSync(new URL('../app/components/orchestrator/OrchestratorOverview.vue', import.meta.url), 'utf8')
  const nav = overview.slice(overview.indexOf('<nav '), overview.indexOf('</nav>'))
  assert.match(overview, /label: view\.value === 'graph' \? graphTitle\(phase\.title\) : phase\.title/)
  assert.match(overview, /phaseChoices = computed\(\(\) => navigationPhases\.value\.map/)
  assert.match(nav, /in navigationPhases"/)
  assert.match(nav, /:title="label"/)
  assert.match(nav, /class="step__title">{{ label }}/)
  assert.match(nav, /:options="phaseChoices"/)
  assert.doesNotMatch(nav, /phase\.title/)
})

test('canvas names, tooltips, outline rows and inspector headings use projected labels', () => {
  const component = (name: string) => readFileSync(new URL(
    '../app/components/orchestrator/OrchestratorGraph' + name + '.vue', import.meta.url,
  ), 'utf8')
  const canvas = component('Canvas')
  assert.match(canvas, /:aria-label="labelOf\(s\.id\)"/)
  assert.match(canvas, /:title="labelOf\(s\.id\)"/)
  assert.match(canvas, /titleOf\(row\.node\)/)
  assert.match(canvas, /scrubText\(personaName\(p\), 120\)/)
  const inspector = component('Inspector')
  assert.match(inspector, /<h3 .*node\.title/)
  assert.match(inspector, /scrubText\(personaName\(p\), 120\)/)
  assert.doesNotMatch(canvas + inspector, /\b(?:task|phase)\.title\b/)
})

test('a failure diagnostic shown beside Graph passes the privacy boundary, the saved note unchanged (f-mxxsrn314i7k)', () => {
  const pane = readFileSync(new URL('../app/components/orchestrator/OrchestratorPane.vue', import.meta.url), 'utf8')
  assert.match(pane, /const note = computed\(\(\) => inGraph\.value \? graphNote\(diagnostic\.value\) : diagnostic\.value\)/)
  assert.match(pane, /trackerProblem = computed\(\(\) => inGraph\.value \? graphNote\(run\.value\?\.tracker\?\.problem\) : run\.value\?\.tracker\?\.problem\)/)
  assert.match(pane, /<span>{{ trackerProblem }}<\/span>/)
  assert.match(pane, /role="status">{{ note }}<\/p>/)
  assert.equal(graphNote('Run failed. password=FAKEERROR at step 2').includes('FAKEERROR'), false)
  assert.match(graphNote('Run failed. password=FAKEERROR at step 2'), /^Run failed\./)
  assert.equal(graphNote(null), null)
})

test('the sidebar beside Graph shows no authentication header from the title or goal (f-mxxsrn313mag)', () => {
  const sidebar = readFileSync(new URL('../app/components/AppSidebarOrchestrator.vue', import.meta.url), 'utf8')
  assert.match(sidebar, /name: redactCredentials\(personaName\(persona\)\)/)
  const run = mockRunGraph('historical')
  for (const [title, goal] of [['Authorization: Bearer EXAMPLECANARY', 'Goal'], ['', 'Authorization: Bearer EXAMPLECANARY\nmore']]) {
    run.title = title!
    run.goal = goal!
    const shown = redactCredentials(runHeader(run).title)
    assert.doesNotMatch(shown, /EXAMPLECANARY|Bearer/)
  }
})
