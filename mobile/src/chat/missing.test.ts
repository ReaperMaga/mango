import { expect, test } from 'vitest'
import { whyMissing, type MissingFacts } from './missing'

const facts = (over: Partial<MissingFacts> = {}): MissingFacts =>
  ({ caughtUp: true, offline: false, had: false, envs: ['ok'], reads: ['read'], ...over })

test('a chat is only gone once every environment answered without it', () => {
  expect(whyMissing(facts())).toBe('gone')
  expect(whyMissing(facts({ envs: [], reads: [] }))).toBe('gone')
})

test('while something is still read it may come', () => {
  expect(whyMissing(facts({ caughtUp: false, envs: [], reads: [] }))).toBe('reading')
  expect(whyMissing(facts({ envs: ['ok', 'checking'] }))).toBe('reading')
  expect(whyMissing(facts({ reads: ['read', 'reading'] }))).toBe('reading')
})

test('out of reach is not deleted', () => {
  expect(whyMissing(facts({ offline: true, caughtUp: false }))).toBe('unread')
  expect(whyMissing(facts({ envs: ['ok', 'error'] }))).toBe('unread')
  expect(whyMissing(facts({ reads: ['read', 'failed'] }))).toBe('unread')
  expect(whyMissing(facts({ reads: [] }))).toBe('unread')
})

test('one that was here a moment ago was taken away', () => {
  expect(whyMissing(facts({ had: true, offline: true, envs: ['error'] }))).toBe('gone')
})
