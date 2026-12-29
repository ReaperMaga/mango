import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { VoiceModel, VoiceModelId } from '../app/types/ipc.ts'
import { MODEL_IDS, defaultModel, knowsLanguage } from '../app/utils/voiceModels.ts'

const here = (...ids: VoiceModelId[]): VoiceModel[] =>
  MODEL_IDS.map(id => ({ id, name: id, sizeBytes: 1, downloaded: ids.includes(id), downloading: false }))

test('with nothing downloaded, Parakeet is offered unless it does not know the language', () => {
  assert.equal(defaultModel([], null), 'parakeet')
  assert.equal(defaultModel(here(), 'de'), 'parakeet')
  assert.equal(defaultModel(here(), 'ja'), 'small')
})

test('someone who never picked a model keeps the one they have', () => {
  assert.equal(defaultModel(here('base'), null), 'base')
  assert.equal(defaultModel(here('base', 'parakeet'), 'de'), 'parakeet')
  assert.equal(defaultModel(here('base', 'parakeet'), 'ja'), 'base')
})

test('the languages offered in Settings are told apart as the backend does', () => {
  const rust = readFileSync(new URL('../src-tauri/src/voice/parakeet.rs', import.meta.url), 'utf8')
  const known = [...rust.match(/pub const LANGUAGES[^=]+= \[([^\]]+)\]/)![1]!.matchAll(/"(\w+)"/g)].map(m => m[1]!)
  const store = readFileSync(new URL('../app/stores/voice.ts', import.meta.url), 'utf8')
  const offered = [...store.match(/VOICE_LANGUAGES[^=]+= \[([^\]]+)\]/)![1]!.matchAll(/'(\w+)'/g)].map(m => m[1]!)
  assert.equal(known.length, 25)
  assert.ok(offered.length > 10)
  for (const code of offered) assert.equal(knowsLanguage('parakeet', code), known.includes(code), code)
})
