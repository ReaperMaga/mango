import type { WorkflowAction } from './orchestrationWorkflow.ts'

/** In-memory Git and GitHub for the browser preview. */
export function mockRepository() {
  let branch = 'main'
  let n = 1
  let head = 'a'.repeat(40)
  const refs = new Map([[branch, head]])
  const pulls: { number: number; branch: string; base: string; merged: boolean }[] = []
  return {
    commit() { head = (++n).toString(16).padStart(40, '0') },
    run(repo: string | null, a: WorkflowAction) {
      switch (a.kind) {
        case 'inspect': return { branch, head, dirty: false }
        case 'repository': return { full_name: repo, default_branch: 'main' }
        case 'branch': return { name: a.branch, commit: { sha: refs.get(a.branch) } }
        case 'checkout': branch = a.branch; head = a.start; return
        case 'verify': if (branch !== a.branch || head !== a.head) throw new Error('Checkout changed.'); return
        case 'rules': return []
        case 'publish': refs.set(a.branch, a.head); return
        case 'find': return pulls.filter(p => p.branch === a.branch)
        case 'open': {
          const pr = { number: pulls.length + 1, branch: a.branch, base: a.base, merged: false }
          pulls.push(pr)
          return pr
        }
        case 'pull': {
          const p = pulls[a.number - 1]!
          const side = (ref: string) => ({ ref, repo: { full_name: repo }, sha: refs.get(ref) })
          return { number: a.number, html_url: 'https://github.com/' + repo + '/pull/' + a.number, state: p.merged ? 'closed' : 'open', merged: p.merged, head: side(p.branch), base: side(p.base) }
        }
        case 'merge': {
          const p = pulls[a.number - 1]!
          p.merged = true
          refs.set(p.base, a.head)
          return
        }
        case 'checks': return { total_count: 1, check_runs: [{ head_sha: a.head, status: 'completed', conclusion: 'success' }] }
      }
    },
  }
}

const projects = new Map<string, ReturnType<typeof mockRepository>>()
export function previewRepo(path: string) {
  if (!projects.has(path)) projects.set(path, mockRepository())
  return projects.get(path)!
}
