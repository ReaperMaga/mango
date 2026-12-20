import test from 'node:test'
import assert from 'node:assert/strict'
import { instructions } from '../app/utils/executionPolicy.ts'
import { newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'

test('German issue and PR requirements survive a restart and override local commit defaults', () => {
  const run = newOrchestration('/p', { agent: 'claude', model: 'opus', effort: 'high', mode: 'auto' }, 1000)
  run.settings.commit = false
  run.goal = [
    'Baue einen Warenkorb.',
    'Ich möchte, dass wir GitHub Issues erstellen und immer ein PR erstellt wird.',
    'Alles soll in Issues unterteilt werden, bevor es commited wird.',
    'Alles soll commited werden, gepusht werden und dann PRs erstellt werden.',
  ].join(' ')
  startRun(run)
  for (const o of [run, normalizeOrchestration(JSON.parse(JSON.stringify(run)))!]) {
    assert.equal(o.policy?.pullRequests, true)
    assert.equal(o.policy?.branches, true)
    assert.equal(o.policy?.issues, true)
    assert.equal(o.policy?.taskIssues, true)
    assert.equal(o.settings.commit, true)
    assert.equal(o.tracker?.push, true)
    assert.equal(o.policy?.merge, false)
  }
})

test('German workflow commands distinguish publication from questions, descriptions and restrictions', () => {
  assert.deepEqual(instructions('Bitte erstelle immer einen Pull Request.'), { pullRequests: true })
  assert.deepEqual(instructions('Immer einen PR erstellen. Nicht pushen. Nicht committen.'), {
    pullRequests: true, push: false, commit: false,
  })
  assert.deepEqual(instructions('GitHub Issues erstellen. Committen und pushen.'), { issues: true, commit: true, push: true })
  assert.deepEqual(instructions('Erstelle immer einen PR. Never push.'), { pullRequests: true, push: false })
  assert.deepEqual(instructions('Erstelle immer einen PR, aber nicht automatisch pushen.'), { pullRequests: true, push: false })
  assert.deepEqual(instructions('Bitte nicht committen und pushen.'), { commit: false, push: false })
  assert.deepEqual(instructions('Nie direkt auf main pushen.'), { branches: true })
  assert.deepEqual(instructions('Alles soll in Issues unterteilt werden, bevor es committet wird.'), { issues: true, taskIssues: true })
  for (const goal of [
    'Kannst du immer einen PR erstellen?', 'Zeige, wie wir PRs erstellen.',
    'Keine PRs erstellen.', 'Erstelle eine Anleitung zum Pushen.', 'Nur lokal arbeiten.',
    'Erstelle immer einen PR, wenn ich zustimme.', 'Erstelle keine GitHub Issues.',
  ]) assert.deepEqual(instructions(goal), {}, goal)
})
