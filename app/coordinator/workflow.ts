import { parseRepo } from '../utils/orchestration.ts'
import { workflowRef, sha } from '../utils/executionPolicy.ts'
import type { Workflow } from '../utils/orchestrationWorkflow.ts'
import type { GhExec } from './tracker.ts'

// Keep in step with gh_run_workflow and git::run_workflow. No shell, no user
// supplied argv, no remote URLs in errors, and no push selected by HEAD.
export function environmentWorkflow(git: GhExec, gh: GhExec): Workflow {
  return async (expected, a, authorize) => {
    // Network and Git reads can outlive the approval or ownership that began the operation.
    const beforeWrite = () => {
      if (!authorize) throw new Error('Missing workflow authorization.')
      authorize()
    }
    const repo = parseRepo(expected)
    if (expected && !repo) throw new Error('Invalid run repository.')
    if ('branch' in a && !workflowRef(a.branch) || 'base' in a && !workflowRef(a.base) ||
        'head' in a && !sha(a.head) || 'start' in a && !sha(a.start) ||
        'previous' in a && a.previous !== undefined && !sha(a.previous) ||
        'number' in a && (!Number.isSafeInteger(a.number) || a.number < 1)) throw new Error('Invalid workflow arguments.')
    if (repo) {
      const path = repo.owner + '/' + repo.repo
      const urls = ['https://' + repo.host + '/', 'git@' + repo.host + ':', 'ssh://git@' + repo.host + '/'].map(s => (s + path).toLowerCase())
      for (const flags of [[], ['--push']]) {
        const url = await git(['remote', 'get-url', ...flags, '--all', 'origin'])
        if (!urls.includes(url.trimEnd().replace(/\/+$/, '').replace(/\.git$/, '').toLowerCase())) throw new Error('Set origin and its single push URL to the run repository.')
      }
    }
    const inspect = async () => {
      const status = await git(['status', '--porcelain=v2', '--branch', '--untracked-files=all'])
      return {
        branch: /^# branch\.head (.+)$/m.exec(status)?.[1],
        head: /^# branch\.oid (.+)$/m.exec(status)?.[1],
        dirty: /^[^#\n]/m.test(status),
      }
    }
    if (a.kind === 'inspect') return inspect()
    if (a.kind === 'checkout' || a.kind === 'publish' || a.kind === 'verify') {
      const current = await inspect()
      if (current.dirty && !(a.kind === 'verify' && a.dirty)) throw new Error('Commit or set aside outstanding changes first.')
      if (a.kind !== 'verify' && !/^feat\/mango-[\w-]+$/.test(a.branch)) throw new Error('Expected a dedicated Mango branch.')
      if (a.kind === 'checkout') {
        if (a.fetch) {
          if (!repo) throw new Error('Missing origin.')
          beforeWrite()
          await git(['fetch', '--no-tags', '--no-recurse-submodules', 'origin', 'refs/heads/' + a.base])
          if ((await git(['rev-parse', 'FETCH_HEAD'])).trim() !== a.start) throw new Error('Base branch moved. Resume to retry.')
        }
        beforeWrite()
        return git(['switch', '--no-track', '-c', a.branch, a.start])
      }
      if (current.head !== a.head || current.branch !== a.branch) throw new Error('The phase checkout changed.')
      if (a.kind === 'verify') {
        await git(['merge-base', '--is-ancestor', a.start, a.head]).catch(() => {
          throw new Error('The history of ' + a.branch + ' was rewritten: the last verified commit is no longer part of it.')
        })
        if (a.dirty) return
        if (!(await git(['diff', '--no-ext-diff', '--name-only', a.start, a.head, '--'])).trim()) throw new Error('The phase commit contains no changes.')
        return
      }
      if (!repo) throw new Error('Missing push destination.')
      const target = 'refs/heads/' + a.branch
      const remote = (await git(['ls-remote', '--refs', 'origin', target])).trim()
      if (remote === a.head + '\t' + target) return
      // Only a branch still where this run left it may go on, and never by force: git refuses anything but a fast-forward.
      if (remote && !(a.previous && remote === a.previous + '\t' + target)) throw new Error('The remote phase branch already exists at a different commit.')
      beforeWrite()
      return git(['-c', 'remote.origin.mirror=false', 'push', '--no-follow-tags', '--recurse-submodules=no', 'origin', a.head + ':refs/heads/' + a.branch])
    }
    if (!repo) throw new Error('Missing GitHub repository.')
    const api = async (suffix: string, method = 'GET', body?: unknown) => {
      const host = repo.host === 'github.com' ? [] : ['--hostname', repo.host]
      const path = 'repos/' + repo.owner + '/' + repo.repo + suffix
      if (method !== 'GET') beforeWrite()
      return JSON.parse(await gh(['api', ...host, path, '--method', method, ...(body ? ['--input', '-'] : [])], body ? JSON.stringify(body) : undefined))
    }
    switch (a.kind) {
      case 'repository': return api('')
      case 'branch': return api('/branches/' + encodeURIComponent(a.branch))
      case 'rules': return api('/rules/branches/' + encodeURIComponent(a.branch))
      case 'find': return api('/pulls?state=all&head=' + repo.owner + ':' + encodeURIComponent(a.branch))
      case 'open': return api('/pulls', 'POST', { head: a.branch, base: a.base, title: a.title, body: a.body })
      case 'pull': return api('/pulls/' + a.number)
      case 'merge': return api('/pulls/' + a.number + '/merge', 'PUT', { sha: a.head })
      case 'checks': return api('/commits/' + a.head + '/check-runs?per_page=100')
    }
  }
}
