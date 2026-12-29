import type { ApprovalAsk, PermissionMode } from '../agents/types.ts'
import { decideApproval, insideRoot, protectedPath, rulesApply, writtenPaths, type RuleDecision, type RuleSets } from './approvalRules.ts'

export interface Inspected { ask: ApprovalAsk; decision: RuleDecision | null }

/**
 * What the person's approval rules say to a request, with whole-file writes and redirects resolved against the file
 * system. `inside` says for each project-relative path whether writing it would create it (true), change it (false), or
 * cannot be told (null). A missing answer or a link leaves the request to the person. Used where the chat is shown
 * (`agents/index.ts`) and, with nobody connected, in its environment (`chatRunner/runner.ts`).
 */
export async function inspectAsk(ask: ApprovalAsk, at: {
  mode: PermissionMode
  sets: RuleSets
  cwd: string
  inside(paths: string[]): Promise<(boolean | null)[]>
}): Promise<Inspected> {
  const { cwd, mode, sets } = at
  const manual: Inspected = { ask: { kind: 'other' }, decision: null }
  if (!rulesApply(mode)) return manual
  const decide = (request: ApprovalAsk) => decideApproval(request, sets, cwd, mode)
  const decision = decide(ask)
  if (decision?.action === 'deny') return { ask, decision }
  const paths = writtenPaths(ask, cwd)
  if (!paths.length) return { ask, decision }
  const rels: string[] = []
  for (const path of paths) {
    // Removing .. lexically could skip a symlink along the way.
    if (path.split(/[\\/]/).includes('..')) return manual
    const rel = insideRoot(path, cwd)
    if (!rel || protectedPath(rel)) return { ask, decision: null }
    rels.push(rel)
  }
  try {
    const creates = await at.inside(rels)
    if (creates.length !== rels.length || !creates.every((v): v is boolean => typeof v === 'boolean')) return manual
    if (ask.kind === 'write') ask = { ...ask, files: ask.files.map((f, i) => ({ ...f, create: creates[i]! })) }
    if (ask.kind === 'command') ask = { ...ask, redirectCreates: creates }
    return { ask, decision: decide(ask) }
  } catch {
    return manual
  }
}
