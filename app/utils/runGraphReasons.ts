import type { GraphReason, GraphStatus } from '../types/runGraph.ts'

/* How a step's reason for waiting reads, for every view of a run. Plain Node, pure: nothing here reaches the run. */

/** Statuses where a reason is something still to happen; otherwise it explains a result. */
export const PENDING_STATUSES: readonly GraphStatus[] = ['planned', 'queued', 'ready', 'waiting', 'blocked', 'paused']

/**
 * The `graphUI` key a reason reads as for a status, with the node it names (null: none) and its label. A pending
 * step waits for its prerequisite; a closed phase or finished step names the child that decided it ("because of"),
 * never an ongoing wait. Every view says it with the same words.
 */
export function reasonWords(reason: GraphReason | null | undefined, status: GraphStatus | undefined, has: (id: string) => boolean):
  { key: string; nodeId: string | null; label: string } | null {
  if (!reason) return null
  const pending = !!status && PENDING_STATUSES.includes(status)
  switch (reason.code) {
    case 'prerequisite': {
      const at = reason.nodeId && has(reason.nodeId) ? reason.nodeId : null
      return { key: at ? (pending ? 'waitFor' : 'because') : 'reason.prerequisite', nodeId: at, label: '' }
    }
    case 'decision':
    case 'approval':
    case 'integration': {
      const at = !pending && reason.nodeId && has(reason.nodeId) ? reason.nodeId : null
      return { key: at ? 'because' : `reason.${reason.code}`, nodeId: at, label: '' }
    }
    case 'file':
    case 'resource': {
      const label = reason.label ?? ''
      const at = reason.heldByNodeId && has(reason.heldByNodeId) ? reason.heldByNodeId : null
      return { key: !label ? `reason.${reason.code}` : at ? `${reason.code}By` : `inspect.r_${reason.code}`, nodeId: at, label }
    }
    default:
      return { key: `reason.${reason.code}`, nodeId: null, label: '' }
  }
}

