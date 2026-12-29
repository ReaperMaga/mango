import type { Orchestration } from '~/types/orchestration'
import { runRepository } from '~/utils/executionPolicy'
import { parseRepo } from '~/utils/orchestration'
import { repoWebUrl } from './forge'

/** A run is shared data. Never open a URL supplied by an agent or another computer. */
export function teamLink(run: Orchestration, kind: 'issues' | 'pull', number: number) {
  const repo = parseRepo(runRepository(run))
  const url = repo && repoWebUrl({ ...repo, provider: 'github' })
  return url && Number.isSafeInteger(number) && number > 0 ? url + '/' + kind + '/' + number : null
}
