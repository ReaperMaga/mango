import type { GhRepoLink } from '~/types/ipc'
import type { Orchestration } from '~/types/orchestration'
import { instructions, needsRepository, pinRepository, preparePolicy, runRepository } from '~/utils/executionPolicy'
import { parseRepo, repoText } from '~/utils/orchestration'
import { repoWebUrl } from './forge'

/** What the person confirms on the phone. Explicit goal instructions win over switches. */
export function teamOptions(goal: string, commit: boolean, pulls: boolean, review: boolean) {
  const rules = instructions(goal)
  const required = !!(rules.pullRequests || rules.merge)
  return {
    commit: rules.commit ?? commit,
    fixedCommit: rules.commit !== undefined,
    pulls: required || pulls,
    fixedPulls: required,
    review: !!rules.review || review,
    fixedReview: !!rules.review,
    push: rules.push ?? (required || pulls),
    merge: !!rules.merge,
    issues: !!rules.issues || required || pulls,
  }
}

/** Writes what the goal and the pull request switch ask for into the run, as the coordinator reads it back. */
export function bindPolicy(run: Orchestration, pulls: boolean) {
  // The coordinator normalizes line endings and blank lines on read. Bind the
  // switch to exactly that text so pasted goals keep their PR requirement.
  run.goal = run.goal.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  preparePolicy(run)
  if (pulls) {
    run.policy!.pullRequests = true
    preparePolicy(run)
  }
}

/** Resolve the repository before writing the draft. The coordinator verifies origin again before publishing. */
export async function prepareTeam(run: Orchestration, pulls: boolean, lookup: (path: string) => Promise<GhRepoLink | null>) {
  bindPolicy(run, pulls)
  if (!needsRepository(run)) return
  const link = await lookup(run.projectPath)
  if (!link || link.provider !== 'github' || !repoWebUrl(link)) throw new Error('Connect this project to GitHub first.')
  const actual = repoText(link)
  const expected = run.policy?.repo ?? runRepository(run)
  if (expected && expected.toLowerCase() !== actual.toLowerCase()) throw new Error('The project does not match the requested repository.')
  pinRepository(run, actual)
}

/** A run is shared data. Never open a URL supplied by an agent or another computer. */
export function teamLink(run: Orchestration, kind: 'issues' | 'pull', number: number) {
  const repo = parseRepo(runRepository(run))
  const url = repo && repoWebUrl({ ...repo, provider: 'github' })
  return url && Number.isSafeInteger(number) && number > 0 ? url + '/' + kind + '/' + number : null
}
