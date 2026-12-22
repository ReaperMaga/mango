import { graphEdge, graphNodeId } from '../../app/types/runGraph.ts'
import type {
  GraphAttempt, GraphInspector, GraphLiveState, GraphNode, GraphNodeKind,
  GraphNodeState, GraphStatus, GraphViewport, RunGraph,
} from '../../app/types/runGraph.ts'

interface Fixture {
  graph: RunGraph
  live: GraphLiveState
  viewport: GraphViewport
  inspector: GraphInspector
}

const phase = 'export'
const attempt = (round: number): GraphAttempt => ({
  id: JSON.stringify([1, round, 1]), revision: 1, round, tryNumber: 1,
})

function node(kind: GraphNodeKind, phaseId: string | null = null, entity: string | null = null,
  title: string | null = null, job: GraphAttempt | null = null): GraphNode {
  return { id: graphNodeId(kind, phaseId, entity, job?.id ?? null), kind, phaseId, title, attempt: job }
}

function state(status: GraphStatus, personaId: string | null = null, reason: GraphNodeState['reason'] = null): GraphNodeState {
  return { status, personaId, reason, model: null, measurements: null }
}

const goal = node('goal', null, null, 'Export a table')
const plan = node('plan')
const group = node('phase', phase, null, 'CSV export')
const writer = node('task', phase, 'writer', 'Encode rows')
const tests = node('task', phase, 'tests', 'Test quoting')
const integration = node('integration', phase)
const review = node('review', phase, 'reviewer', null, attempt(0))
const finding = node('finding', phase, 'quotes', 'Missing escape for embedded quotes')
const fix = node('fix', phase, 'quotes', null, attempt(0))
const recheck = node('recheck', phase, 'reviewer', null, attempt(1))
const completion = node('completion')
const outcome = node('outcome')

/** Both views use identical topology. Collapsing redirects external connections
 * to the phase group at layout time, without removing underlying identities. */
function active(expanded: boolean): Fixture {
  const runId = 'table'
  return {
    graph: {
      runId,
      nodes: [goal, plan, group, writer, tests, integration, review, finding, fix, recheck, completion, outcome],
      edges: [
        graphEdge('history', goal.id, plan.id),
        graphEdge('dependency', plan.id, writer.id),
        graphEdge('dependency', plan.id, tests.id),
        graphEdge('dependency', writer.id, integration.id),
        graphEdge('dependency', tests.id, integration.id),
        graphEdge('history', integration.id, review.id),
        graphEdge('history', review.id, finding.id),
        graphEdge('dependency', finding.id, fix.id),
        graphEdge('dependency', fix.id, recheck.id),
        graphEdge('dependency', recheck.id, completion.id),
        graphEdge('dependency', completion.id, outcome.id),
      ],
    },
    live: {
      attemptNodes: new Map(), plannedEdges: new Set([
        graphEdge('dependency', recheck.id, completion.id).id, graphEdge('dependency', completion.id, outcome.id).id,
      ]),
      runId, freshness: 'local', observedAt: 1700000010000, history: 'complete',
      measurements: null, criticalPath: null,
      nodes: new Map([
        [goal.id, state('finished')], [plan.id, state('finished', 'lead')],
        [group.id, state('running')], [writer.id, state('finished', 'worker-a')],
        [tests.id, state('finished', 'worker-b')], [integration.id, state('finished')],
        [review.id, state('finished', 'reviewer')],
        [finding.id, state('waiting', 'reviewer', { code: 'prerequisite', nodeId: recheck.id })],
        [fix.id, {
          ...state('running', 'lead'), model: 'sample',
          measurements: {
            startedAt: 1700000009000, endedAt: null, wallMs: 1000, activeMs: null, agentMs: null,
            turns: null, tokens: null, costUsd: null, conflicts: null, duplicateChecksAvoided: null,
          },
        }],
        [recheck.id, state('blocked', 'reviewer', { code: 'prerequisite', nodeId: fix.id })],
        [completion.id, state('planned')], [outcome.id, state('planned')],
      ]),
    },
    viewport: {
      offset: { x: 0, y: 0 }, zoom: 1, expandedPhaseIds: expanded ? [phase] : [],
      selectedNodeId: expanded ? fix.id : group.id, query: '', follow: false, highlight: 'none',
    },
    inspector: expanded ? {
      nodeId: fix.id, entries: [{ kind: 'brief', text: 'Escape embedded quotes.' }],
      destinations: [{ view: 'reviews', phase }, { view: 'chat', personaId: 'lead' }], truncated: false,
    } : {
      nodeId: group.id, entries: [{ kind: 'finding', text: finding.title! }],
      destinations: [{ view: 'reviews', phase }], truncated: false,
    },
  }
}

export const collapsed = active(false)
export const expanded = active(true)

/** An explicit incomplete outcome survives a gap in history. Do not invent
 * intermediate jobs, timestamps or a passing check from the report. */
export const incompleteHistory: Fixture = {
  graph: {
    runId: 'partial', nodes: [goal, group, completion, outcome],
    edges: [graphEdge('history', completion.id, outcome.id)],
  },
  live: {
    attemptNodes: new Map(), plannedEdges: new Set(),
    runId: 'partial', freshness: 'remote-stale', observedAt: null, history: 'partial',
    measurements: null, criticalPath: null,
    nodes: new Map([
      [goal.id, state('finished')], [group.id, state('unknown', null, { code: 'missing-history' })],
      [completion.id, state('unverified')], [outcome.id, state('incomplete', null, { code: 'unverified' })],
    ]),
  },
  viewport: { ...collapsed.viewport, selectedNodeId: outcome.id },
  inspector: {
    nodeId: outcome.id, entries: [{ kind: 'evidence', text: 'Worker reported a test run.', result: 'reported' }],
    destinations: [{ view: 'results', phase }], truncated: false,
  },
}
