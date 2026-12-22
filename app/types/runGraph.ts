/**
 * Disposable, read-only views of one run. Never persist these or feed them back to
 * the scheduler. Keep only the current projection, with one live entry per node.
 * A clock tick changes neither topology nor layout.
 */
export interface RunGraph {
  readonly runId: string
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
}

export type GraphNodeKind =
  | 'goal' | 'plan' | 'approval' | 'phase' | 'assign' | 'task' | 'decision' | 'steer'
  | 'build' | 'integration' | 'verification' | 'earlyReview' | 'review' | 'finding' | 'fix' | 'recheck' | 'repair'
  | 'commit' | 'ci' | 'publication' | 'completion' | 'summary' | 'outcome'

export interface GraphAttempt {
  /** Saved attempt ID, or a stable tuple of recorded revision, round and try. */
  readonly id: string
  readonly revision: number | null
  /** Zero-based like RunAttempt.round. */
  readonly round: number | null
  readonly tryNumber: number | null
}

export interface GraphNode {
  readonly id: string
  readonly kind: GraphNodeKind
  /** The phase group and its children share the saved phase ID. Run steps use null. */
  readonly phaseId: string | null
  readonly attempt: GraphAttempt | null
  /** Sanitized public title only. Localize the kind in the renderer. */
  readonly title: string | null
  /** Localized stage label for a lead turn. Its execution identity stays build. */
  readonly label?: GraphNodeKind | 'investigation' | 'diagnosis' | 'report'
  /** A replacement split precedes the proposal and stays visible outside the phase frame. */
  readonly proposal?: true
}

export interface GraphEdge {
  readonly id: string
  readonly from: string
  readonly to: string
  /** Only dependency edges express prerequisites. History records actual sequence. */
  readonly kind: 'dependency' | 'history'
}

/** IDs are scoped to runId. Use saved entity IDs, never titles, positions or state.
 * JSON tuples keep separators in source IDs unambiguous. */
export function graphNodeId(kind: GraphNodeKind, phaseId: string | null, entityId: string | null, attemptId: string | null) {
  return JSON.stringify([kind, phaseId, entityId, attemptId])
}

export function graphEdge(kind: GraphEdge['kind'], from: string, to: string): GraphEdge {
  return { id: JSON.stringify([from, to]), kind, from, to }
}

export type GraphStatus =
  | 'unknown' | 'planned' | 'queued' | 'ready' | 'running' | 'waiting' | 'blocked'
  | 'integrating' | 'reviewing' | 'verifying' | 'failed' | 'skipped' | 'paused'
  | 'interrupted' | 'stopped' | 'incomplete' | 'superseded' | 'finished'
  | 'unverified' | 'accepted-exception'

export type GraphReason =
  | { readonly code: 'prerequisite' | 'decision' | 'approval' | 'integration' | 'issueSync'; readonly nodeId: string | null }
  | { readonly code: 'file' | 'resource'; readonly label: string | null; readonly heldByNodeId: string | null }
  | { readonly code: 'worker' | 'permission' | 'ci' | 'steering' | 'changed-input' | 'conflict'
      | 'limit' | 'no-progress' | 'timeout' | 'missing-history' | 'unverified' | 'unknown' }

/** Epoch milliseconds for instants. Missing measurements are null, including usage. */
export interface GraphMeasurements {
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly wallMs: number | null
  readonly activeMs: number | null
  /** Sum across agents, including concurrent time. */
  readonly agentMs: number | null
  readonly turns: number | null
  readonly tokens: number | null
  readonly costUsd: number | null
  readonly conflicts: number | null
  readonly duplicateChecksAvoided: number | null
}

export interface GraphNodeState {
  /** Running states require observed activity. A scheduled job is at most ready. */
  readonly status: GraphStatus
  readonly reason: GraphReason | null
  readonly personaId: string | null
  readonly model: string | null
  readonly measurements: GraphMeasurements | null
  /** Earlier try of a step that already has a replacement. Still inspectable in history. */
  readonly replaced?: true
  readonly operation?: import('./orchestration.ts').RunAttempt['operation']
}

export interface GraphLiveState {
  /** Observations and future styling can change without altering topology. */
  readonly attemptNodes: ReadonlyMap<string, string>
  readonly plannedEdges: ReadonlySet<string>
  readonly runId: string
  readonly freshness: 'local' | 'remote-current' | 'remote-stale' | 'unknown'
  readonly observedAt: number | null
  readonly history: 'complete' | 'partial' | 'unknown'
  readonly nodes: ReadonlyMap<string, GraphNodeState>
  readonly measurements: GraphMeasurements | null
  readonly criticalPath: {
    readonly kind: 'estimate'
    readonly basis: 'dependencies' | 'durations'
    readonly nodeIds: readonly string[]
    readonly durationMs: number | null
  } | null
}

/** Navigation only. Resolve references within this run, including persona chats.
 * No URLs, commands, approval payloads or callbacks. */
export type GraphDestination =
  | { readonly view: 'chat'; readonly personaId: string }
  | { readonly view: 'decision'; readonly decisionId: string }
  | { readonly view: 'tasks'; readonly phase: string; readonly task: string }
  | { readonly view: 'results' | 'reviews' | 'changes' | 'artifacts' | 'plan'; readonly phase?: string; readonly task?: string; readonly path?: string }

/** Privacy allow-list for on-demand detail. Construct fields individually from
 * sanitized team-visible records. Omit uncertain values. Never spread a source
 * record or include scratch, Ask Mango, chat text, tool I/O, secrets, absolute
 * paths, attachment bytes or raw diffs. Use links for full records.
 * Inputs and dependents come from edges. */
export const graphDetailLimits = {
  titleChars: 120, excerptChars: 600, entries: 24, destinations: 8,
} as const

export type GraphDetail =
  | { readonly kind: 'brief' | 'report' | 'scope' | 'change' | 'finding' | 'fix' | 'artifact'; readonly text: string }
  | {
      readonly kind: 'evidence'; readonly text: string
      readonly result: 'reported' | 'manual' | 'unknown' | 'stale' | 'interrupted' | 'observed-pass' | 'observed-fail' | 'reused'
      /** A tool run's exit, only when it really ended; its measured duration; the results holding a reused source. */
      readonly exit?: number | null
      readonly durationMs?: number | null
      readonly source?: GraphDestination | null
    }

export interface GraphInspector {
  readonly nodeId: string
  readonly entries: readonly GraphDetail[]
  readonly destinations: readonly GraphDestination[]
  readonly truncated: boolean
}

export interface GraphPoint { readonly x: number; readonly y: number }
export interface GraphRect extends GraphPoint { readonly width: number; readonly height: number }

/** World coordinates of visible nodes and directed routes, keyed by stable IDs. */
export interface GraphLayout {
  readonly bounds: GraphRect
  readonly nodes: ReadonlyMap<string, GraphRect>
  readonly edges: ReadonlyMap<string, readonly GraphPoint[]>
}

/** Window-local state. Only changing expansion affects which nodes need layout. */
export interface GraphViewport {
  readonly offset: GraphPoint
  readonly zoom: number
  readonly expandedPhaseIds: readonly string[]
  readonly selectedNodeId: string | null
  readonly query: string
  readonly follow: boolean
  readonly highlight: 'none' | 'ancestors' | 'descendants' | 'critical-path'
}
