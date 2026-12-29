import { expect, it } from 'vitest'
import { newOrchestration } from '~/utils/orchestration'
import { teamLink } from './teamWorkflow'

it('links only to numbers in the repository the run is pinned to', () => {
  const run = newOrchestration('env://host/dev/home/agent/shop', { agent: 'codex', model: 'default' })
  expect(teamLink(run, 'issues', 12)).toBeNull()
  run.tracker = { kind: 'github', repo: 'org/shop' }
  expect(teamLink(run, 'pull', 38)).toBe('https://github.com/org/shop/pull/38')
  expect(teamLink(run, 'issues', -1)).toBeNull()
})
