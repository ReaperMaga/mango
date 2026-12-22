/**
 * How the interface names a phase that stands for a workflow stage.
 *
 *   node --test tests/runStageNames.test.ts      (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { namedAfterStage, stageKey } from '../app/utils/runStageNames.ts'
import { STAGES, stageTitle } from '../app/utils/runWorkflow.ts'
import { setupUI } from '../app/i18n/messages/setupUI.ts'

test('every stage has a name in every language', () => {
  for (const [language, words] of Object.entries(setupUI)) for (const type of STAGES) {
    const name = (words as Record<string, string>)[stageKey(type).replace('setupUI.', '')]
    assert.ok(name, `${language}: ${type}`)
    assert.equal(name[0], name[0]!.toUpperCase(), `${language}: ${name}`)
  }
})

test('a phase titled with its stage alone is named after it', () => {
  for (const stage of STAGES) assert.equal(namedAfterStage({ title: stageTitle(stage), stage }), stage)
  assert.equal(namedAfterStage({ title: ' Visual Review ', stage: 'visual-review' }), 'visual-review')
})

test('a title of its own stays, and so does one without a stage', () => {
  assert.equal(namedAfterStage({ title: 'Review the settings screens', stage: 'visual-review' }), null)
  assert.equal(namedAfterStage({ title: 'visual review' }), null)
  assert.equal(namedAfterStage({ title: 'my stage', stage: 'my-stage' }), null)
})
