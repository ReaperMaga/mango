/**
 * Planning on GitHub from inside the environment: the engine's tracker (`TrackerDeps`, `utils/orchestrationTracker.ts`)
 * with the `gh` CLI that is signed in there. The desktop implements the same calls with its `gh_issue_*` commands
 * (`stores/orchestrator.ts`, `_tracker`); what is written and what is read back (markers, only comments by people with
 * write access, caps) is the shared pure code both feed. Arguments go to `gh` as an array and text through stdin.
 */

import type { IssueRef } from '../types/orchestration.ts'
import type { IssueComment, IssueThread, TrackerDeps } from '../utils/orchestrationTracker.ts'
import { parseRepo } from '../utils/orchestration.ts'

/** Runs `gh` with `args` (and `input` on stdin), resolving with its stdout; rejects with its error. */
export type GhExec = (args: string[], input?: string) => Promise<string>

/** Match git::push_run. Check the effective push URL, including pushurl and Git URL rewrites.
 * Never send the remote URL to the log or a run's record. `authorize` runs after the reads, right before the push, and
 * throws to refuse it (a Stop or a lost run read while they ran). */
export async function pushRun(repoText: string, git: (args: string[]) => Promise<string>, authorize?: () => void) {
  const repo = parseRepo(repoText)
  if (!repo) throw new Error('The run has no GitHub repository.')
  const { host, owner, repo: name } = repo
  const path = `${host}/${owner}/${name}`
  const urls = [`https://${path}`, `ssh://git@${path}`, `git@${host}:${owner}/${name}`]
  const url = (await git(['remote', 'get-url', '--push', '--all', 'origin'])).trimEnd().replace(/\/+$/, '').replace(/\.git$/, '')
  if (!urls.some(u => u.toLowerCase() === url.toLowerCase())) {
    throw new Error("Set origin to the run's GitHub repository with a single push URL.")
  }
  const status = await git(['status', '--porcelain=v2', '--branch', '--untracked-files=no'])
  if (/^# branch\.(head \(detached\)|oid \(initial\))/m.test(status)) {
    throw new Error('Check out a branch with at least one commit before pushing.')
  }
  const track = /^# branch\.upstream /m.test(status) ? [] : ['--set-upstream']
  authorize?.()
  await git(['-c', 'remote.origin.mirror=false', 'push', '--no-follow-tags', '--recurse-submodules=no', ...track, 'origin', 'HEAD'])
}

/** The github.com repository `origin` points at, or null. Another host needs the run's own setting: gh is signed in per host. */
export async function originRepo(git: (args: string[]) => Promise<string>): Promise<string | null> {
  const url = (await git(['remote', 'get-url', 'origin']).catch(() => '')).trim().replace(/\/+$/, '').replace(/\.git$/, '')
  const m = /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+\/[\w.-]+)$/i.exec(url)
  return m && parseRepo(m[1]) ? m[1]! : null
}

const BODY_MAX = 60_000
const TITLE_MAX = 256

const ISSUE_QUERY = `query($owner: String!, $name: String!, $number: Int!, $last: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      number url title body state
      comments(last: $last) { nodes { author { login } authorAssociation body createdAt } }
    }
  }
}`

const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s)
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** The run's repository (`owner/repo` or `host/owner/repo`); throws when it is not one. */
export function ghTracker(repoText: string | undefined, gh: GhExec): TrackerDeps {
  const repo = parseRepo(repoText)
  if (!repo) throw new Error('The run has no GitHub repository to plan on.')
  const host = repo.host === 'github.com' ? [] : ['--hostname', repo.host]
  const path = `repos/${repo.owner}/${repo.repo}/issues`
  const api = async (rest: string, method: string, input: unknown) => {
    const out = await gh(['api', ...host, `${path}${rest}`, '--method', method, '--input', '-'], JSON.stringify(input))
    return out.trim() ? JSON.parse(out) as Record<string, unknown> : {}
  }
  const number = (n: number) => {
    if (!Number.isInteger(n) || n <= 0 || n > 2 ** 31 - 1) throw new Error('That is not an issue number.')
    return n
  }
  return {
    async create(title, body, labels): Promise<IssueRef> {
      const v = await api('', 'POST', { title: cut(title.trim(), TITLE_MAX), body: cut(body, BODY_MAX), labels })
      const n = typeof v.number === 'number' && v.number > 0 ? v.number : 0
      const url = str(v.html_url)
      if (!n || !url.startsWith('https://')) throw new Error('GitHub did not say which issue it made.')
      return { number: n, url }
    },
    async comment(n, body) { await api(`/${number(n)}/comments`, 'POST', { body: cut(body, BODY_MAX) }) },
    async close(n, notPlanned) { await api(`/${number(n)}`, 'PATCH', { state: 'closed', state_reason: notPlanned ? 'not_planned' : 'completed' }) },
    async edit(n, body, title) {
      const t = title ? cut(title.trim(), TITLE_MAX) : ''
      await api(`/${number(n)}`, 'PATCH', { body: cut(body, BODY_MAX), ...(t ? { title: t } : {}) })
    },
    async find(marker): Promise<IssueRef | null> {
      if (!/^<!-- mango-create-[A-Za-z0-9-]{1,100} -->$/.test(marker)) throw new Error('That is not one of Mango\'s issue markers.')
      // As `gh_issue_find`: gh filters, so only the number and address come back.
      const list = JSON.parse(await gh(['api', ...host, `${path}?state=all&sort=created&direction=desc&per_page=100`, '--method', 'GET', '--jq',
        `[.[]|select((.body//"")|contains("${marker}"))|{number,html_url}]`]))
      const v = Array.isArray(list) ? list[0] : undefined
      return typeof v?.number === 'number' && v.number > 0 && str(v.html_url).startsWith('https://') ? { number: v.number, url: v.html_url } : null
    },
    async read(n): Promise<IssueThread> {
      const out = await gh(['api', 'graphql', ...host, '-f', `owner=${repo.owner}`, '-f', `name=${repo.repo}`, '-F', `number=${number(n)}`, '-F', 'last=100', '-f', `query=${ISSUE_QUERY}`])
      return issueThreadFrom(JSON.parse(out))
    },
  }
}

/** The GraphQL answer as an issue with its comments (as `issue_thread_from_json` in `github.rs`). */
export function issueThreadFrom(v: any): IssueThread {
  const issue = v?.data?.repository?.issue
  if (!issue) throw new Error(v?.errors?.[0]?.message ? `GitHub: ${v.errors[0].message}` : 'GitHub has no such issue, or the account gh is signed in with cannot see it.')
  if (issue.state !== 'OPEN' && issue.state !== 'CLOSED') throw new Error('GitHub did not report the issue state.')
  const comments: IssueComment[] = (Array.isArray(issue.comments?.nodes) ? issue.comments.nodes : []).map((c: any) => ({
    author: str(c?.author?.login),
    association: str(c?.authorAssociation).toUpperCase(),
    body: cut(str(c?.body), BODY_MAX),
    createdAt: str(c?.createdAt),
  }))
  return {
    number: typeof issue.number === 'number' ? issue.number : 0,
    url: str(issue.url),
    title: cut(str(issue.title), TITLE_MAX),
    body: cut(str(issue.body), BODY_MAX),
    state: issue.state === 'CLOSED' ? 'closed' : 'open',
    comments,
  }
}
