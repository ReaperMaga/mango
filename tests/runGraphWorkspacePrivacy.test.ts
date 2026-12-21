import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mockRunGraph } from '../app/utils/mockRunGraph.ts'
import { graphTitle, projectRun } from '../app/utils/runGraph.ts'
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
