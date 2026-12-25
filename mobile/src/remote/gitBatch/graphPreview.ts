import { previewFailed, previewGit, type PreviewRepo } from './preview'
import { before, historyOf, newestFirst, resolve, type Commit, type HistoryFile } from './previewHistory'

/**
 * The web preview's Git log: the history of `previewHistory.ts` in git's own words. It answers exactly what `graph.ts`
 * asks; another feature's `log` or `show` is left to its own handler.
 */

/** Every full ref by the commit it is on; `HEAD` leads. */
function refsOf(repo: PreviewRepo): Map<string, string[]> {
  const refs = new Map<string, string[]>([[repo.head!, [repo.branch ? `HEAD -> refs/heads/${repo.branch}` : 'HEAD']]])
  for (const [ref, id] of historyOf(repo).refs) {
    if (ref === `refs/heads/${repo.branch}`) continue
    refs.set(id, [...refs.get(id) ?? [], ref.startsWith('refs/tags/') ? `tag: ${ref}` : ref])
  }
  return refs
}

const emailOf = (author: string) => `${author.split(' ')[0]!.toLowerCase()}@example.com`
const seconds = (ms: number) => String(Math.floor(ms / 1000))
const badRevision = (rev: string) => previewFailed(`fatal: bad revision '${rev}'`, 128)
const option = (args: readonly string[], name: string) => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)

previewGit('log', (repo, args) => {
  if (!args.some(a => a.startsWith('--pretty=format:%H%x1f') && a.endsWith('%x1e'))) return null
  const revs = args.slice(1, args.indexOf('--')).filter(a => !a.startsWith('-'))
  if (repo.empty) return revs.length ? badRevision(revs[0]!) : ''
  const h = historyOf(repo)
  const refs = refsOf(repo)
  const from = args.includes('--branches') ? [...refs.keys()] : []
  for (const rev of revs) {
    const id = resolve(h, repo, rev)
    if (!id || !h.commits.has(id)) return badRevision(rev)
    from.push(id)
  }
  const seen = new Set(from.flatMap(id => [...before(h, id)]))
  const text = option(args, 'grep')?.toLowerCase() ?? ''
  const author = option(args, 'author')?.toLowerCase() ?? ''
  const skip = Number(option(args, 'skip') ?? 0)
  return [...h.commits.values()]
    .filter(c => seen.has(c.hash) && `${c.subject}\n${c.body}`.toLowerCase().includes(text) && `${c.author} <${emailOf(c.author)}>`.toLowerCase().includes(author))
    .sort(newestFirst)
    .slice(skip, skip + Number(option(args, 'max-count') ?? 1000))
    .map(c => `${[c.hash, c.hash.slice(0, 7), c.parents.join(' '), c.author, emailOf(c.author), seconds(c.time), refs.get(c.hash)?.join(', ') ?? '', c.subject].join('\x1f')}\x1e`)
    .join('\n')
})

function diffOf(c: Commit, f: HistoryFile, both: boolean): string {
  const real = c.diffs?.[f.path]
  if (real) return real.endsWith('\n') ? real : `${real}\n`
  const from = f.from && both ? f.from : f.path
  const head = [`diff --git a/${from} b/${f.path}`]
  const added = f.from && !both ? 7 : f.added ?? 0
  const deleted = f.from && !both ? 0 : f.deleted ?? 0
  const isNew = f.status === 'A' || (!!f.from && !both)
  if (isNew) head.push('new file mode 100644')
  if (f.status === 'D') head.push('deleted file mode 100644')
  if (f.from && both) head.push('similarity index 92%', `rename from ${f.from}`, `rename to ${f.path}`)
  if (f.added === null) return [...head, 'index 5d1f0c2..a90b7e4 100644', `Binary files a/${f.path} and b/${f.path} differ`, ''].join('\n')
  const around = isNew || f.status === 'D' ? [] : [' import { ledger } from \'../ledger\'', ' ', ' // Simulated: the preview has no files behind its history.']
  const lines = [
    ...around,
    ...Array.from({ length: deleted }, (_, i) => `-const before${i + 1} = ledger.line(${i + 1})`),
    ...Array.from({ length: added }, (_, i) => `+const after${i + 1} = ledger.lines.at(${i + 1}) ?? ledger.empty`),
    ...(around.length ? [' ', ' export default ledger'] : []),
  ]
  const kept = around.length ? 5 : 0
  return [
    ...head, `--- ${isNew ? '/dev/null' : `a/${from}`}`, `+++ ${f.status === 'D' ? '/dev/null' : `b/${f.path}`}`,
    `@@ -${isNew ? 0 : 1},${kept + deleted} +${f.status === 'D' ? 0 : 1},${kept + added} @@`, ...lines, '',
  ].join('\n')
}

previewGit('show', (repo, args) => {
  const at = args.indexOf('--')
  const rev = args.slice(1, at).find(a => a.endsWith('^{commit}'))
  const meta = args.some(a => a.startsWith('--format=%H%x1f') && a.endsWith('%b'))
  if (at < 0 || !rev || !(meta || args.includes('--format='))) return null
  const h = historyOf(repo)
  const c = h.commits.get(resolve(h, repo, rev) ?? '')
  if (!c) return badRevision(rev)
  if (meta) {
    const who = [c.author, emailOf(c.author), seconds(c.time), c.author, seconds(c.time)]
    return `${[c.hash, c.hash.slice(0, 7), c.parents.join(' '), ...who, refsOf(repo).get(c.hash)?.join(', ') ?? '', c.subject, c.body].join('\x1f')}\n`
  }
  if (args.includes('--name-status')) {
    return c.files.filter(f => !args.includes('--diff-filter=RC') || f.from).map(f => (f.from ? `R092\0${f.from}\0${f.path}\0` : `${f.status}\0${f.path}\0`)).join('')
  }
  if (args.includes('--numstat')) {
    return c.files.map(f => `${f.added ?? '-'}\t${f.deleted ?? '-'}\t${f.from ? `\0${f.from}\0${f.path}` : f.path}\0`).join('')
  }
  const paths = args.slice(at + 1)
  return c.files.filter(f => paths.includes(f.path)).map(f => diffOf(c, f, !!f.from && paths.includes(f.from))).join('')
})
