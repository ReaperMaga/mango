import { afterEach, expect, it } from 'vitest'
import { usePrefs } from '@/state/prefs'
import { markState, releaseState, runState } from './runState'

afterEach(() => usePrefs.setState({ locale: 'system' }))

it('words a run and gives it a tone', () => {
  usePrefs.setState({ locale: 'en' })
  expect((['pending', 'queued', 'success', 'failure', 'cancelled', 'skipped', 'neutral'] as const).map(s => Object.values(runState(s)).join())).toEqual([
    'Running,busy', 'Waiting,idle', 'Passed,good', 'Failed,bad', 'Cancelled,idle', 'Skipped,idle', 'Done,idle',
  ])
  usePrefs.setState({ locale: 'de' })
  expect(runState('failure').word).not.toBe('Failed')
})

it('words a release\'s mark, and what kind of release a tag is', () => {
  usePrefs.setState({ locale: 'en' })
  expect((['running', 'failed', 'cancelled', 'passed', 'tag'] as const).map(m => Object.values(markState(m)).join())).toEqual([
    'Building,busy', 'Build failed,bad', 'Build cancelled,idle', 'Built,good', 'Published,good',
  ])
  const release = { draft: false, prerelease: false, publishedAt: '2026-01-01T00:00:00Z' }
  expect(markState('tag', { ...release, draft: true }).word).toBe('Draft')
  expect(markState('tag', { ...release, publishedAt: null }).word).toBe('Upcoming')
  expect(markState('tag', { ...release, prerelease: true }).word).toBe('Pre-release')
  expect(releaseState({ kind: 'release', key: 'tag:v1', release: { ...release, tag: 'v1' } as never, run: null })).toEqual({ word: 'Published', tone: 'good' })
})
