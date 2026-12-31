/**
 * One turn of a remote project's chat, run inside its environment (`protocol.ts` has the design). It goes on whoever
 * is connected, and ends only when the agent is done, the person stops it, or its environment does. An approval or a
 * question nobody answers waits, however long; what the person's approval rules decide is decided here.
 *
 * No Node APIs: `main.ts` gives it the process, and the tests a simulated one.
 */
import type { AgentAdapter, AgentEvent, AgentRun, SpawnFn } from '../agents/types.ts'
import type { CliAgentId } from '../types/chat.ts'
import type { RunnerAction, RunnerBegin, RunnerLine } from './protocol.ts'
import type { RuleSets } from '../utils/approvalRules.ts'
import { inspectAsk } from '../utils/approvalInspect.ts'

/** Each kind of line without its number. */
type Said = RunnerLine extends infer L ? L extends { i: number } ? Omit<L, 'i'> : never : never

export interface RunnerDeps {
  /** One line of output, in order; it must not be lost once this returns. */
  write(line: string): void
  adapters: Record<CliAgentId, AgentAdapter>
  spawnFor(agent: CliAgentId, begin: RunnerBegin): SpawnFn
  /** Whether each project-relative path is safe to write (false: exists, true: would be created), or unknown. */
  inside(root: string, paths: string[]): (boolean | null)[]
  /** The run has a turn from now on: `device` has it. */
  began(device: string): void
  /** A turn can run without a connected device. Let the host sleep while waiting for the person. */
  working?(active: boolean): void
  /** The person's device saved the turn's end. */
  bye(): void
}

export interface Runner {
  /** A line from Mango, after the handoff. Lines that are not whole or not known are left out. */
  take(line: string): void
  /** The run is being ended from outside. */
  terminate(): void
  /** Another device took the run (`by` in its folder changed). */
  heldBy(device: string): void
  /** Nothing arrived to run. */
  fail(error: string): void
  /** After `turn-end` was written. */
  finished: Promise<void>
}

type Asked = Extract<AgentEvent, { type: 'approval' | 'question' }>
type TaskStart = Extract<AgentEvent, { type: 'task-start' }>

export function createRunner(deps: RunnerDeps): Runner {
  let i = 0
  let begun = false
  let ended = false
  let run: AgentRun | null = null
  let ready = false
  let idle = false
  let rules: RuleSets = { project: [], global: [] }
  let usage: AgentEvent | null = null
  /** Actions done already: one sent again because its answer was lost is only acknowledged. */
  const done = new Set<string>()
  /** What waits for the person, and tasks still running: said again to a device that comes back. */
  const asked = new Map<string, Asked>()
  const tasks = new Map<string, TaskStart>()
  /** Approvals whose rules are being looked at. */
  const looking = new Set<string>()
  let finish!: () => void
  const finished = new Promise<void>(resolve => (finish = resolve))

  let working = false
  const say = (line: Said) => {
    const active = begun && !ended && (tasks.size > 0 || (!idle && !asked.size))
    if (active !== working) {
      working = active
      deps.working?.(active)
    }
    deps.write(JSON.stringify({ i: ++i, ...line }))
  }

  const emit = (e: AgentEvent) => {
    if (ended) return
    switch (e.type) {
      case 'approval':
        void approve(e)
        return
      case 'question':
        asked.set(e.id, e)
        break
      case 'approval-cancelled':
        looking.delete(e.id)
        asked.delete(e.id)
        break
      case 'task-start':
        tasks.set(e.id, e)
        break
      case 'task-end':
        tasks.delete(e.id)
        break
      case 'answered':
        idle = true
        break
      case 'resume':
        idle = false
        break
      case 'workdir':
        folder = e.path
        break
      case 'usage':
        usage = e
        break
      case 'turn-end':
        ended = true
        // A device that joined late has not seen what the turn used.
        if (usage) say({ e: usage })
        say({ e, at: Date.now() })
        finish()
        return
    }
    if ((e.type === 'text-delta' || e.type === 'tool-start') && !e.agent) idle = false
    say({ e })
  }

  /** The folder the rules' paths are checked against: the agent may move into a worktree. */
  let folder = ''
  let mode: RunnerBegin['options']['mode'] = 'ask'

  async function approve(e: Extract<AgentEvent, { type: 'approval' }>) {
    looking.add(e.id)
    const at = folder
    const found = await inspectAsk(e.ask, { mode, sets: rules, cwd: at, inside: async paths => deps.inside(at, paths) })
      .catch(() => ({ ask: { kind: 'other' } as const, decision: null }))
    // Withdrawn, or over, while it was looked at.
    if (!looking.delete(e.id) || ended) return
    const moved = at !== folder
    const event = { ...e, ask: moved ? { kind: 'other' } as const : found.ask }
    if (found.decision && !moved) {
      say({ e: { ...event, decided: found.decision } })
      run?.respondApproval(e.id, found.decision.action === 'allow')
      return
    }
    asked.set(e.id, event)
    say({ e: event })
  }

  const steerReady = () => {
    if (ready || ended) return
    ready = true
    say({ ready: true })
  }

  function begin(b: RunnerBegin) {
    if (begun) return
    begun = true
    rules = b.rules
    folder = b.options.cwd
    mode = b.options.mode
    deps.began(b.device)
    say({ by: b.device })
    try {
      const adapter = deps.adapters[b.agent]
      if (!adapter) throw new Error(`Unknown agent "${b.agent}"`)
      run = adapter.run({ ...b.options, remote: true, spawn: deps.spawnFor(b.agent, b), emit, onSteerReady: steerReady })
    } catch (err) {
      emit({ type: 'turn-end', status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }

  async function act(a: RunnerAction) {
    switch (a.do) {
      case 'approval':
        if (!asked.delete(a.id)) return
        say({ settled: a.id, allow: a.allow })
        run?.respondApproval(a.id, a.allow)
        return
      case 'answer':
        if (!asked.delete(a.id)) return
        say({ settled: a.id, allow: !!a.answers })
        run?.answerQuestion?.(a.id, a.answers)
        return
      case 'steer': {
        const ok = !ended && !!run?.steer && await run.steer(a.input).catch(() => false)
        if (ok) idle = false
        say({ steered: a.n, ok })
        return
      }
      case 'interrupt':
        return run?.interrupt()
      case 'wrapUp':
        return run?.wrapUp?.()
      case 'stopTask':
        return run?.stopTask?.(a.id)
      case 'taskOutput':
        say({ output: a.n, text: await run?.taskOutput?.(a.id).catch(() => null) ?? null })
        return
      case 'rules':
        rules = a.rules
        return
      case 'hello':
        if (ended) return
        for (const e of tasks.values()) say({ e })
        if (ready) say({ ready: true })
        if (idle) say({ e: { type: 'answered' } })
        for (const e of asked.values()) say({ e })
        return
      case 'bye':
        return deps.bye()
    }
  }

  return {
    finished,
    take(line) {
      let m: any
      // The end of a line whose start was lost with a connection: Mango sends it whole again.
      try { m = JSON.parse(line) } catch { return }
      if (!m || typeof m !== 'object' || typeof m.n !== 'string') return
      say({ ack: m.n })
      if (done.has(m.n)) return
      done.add(m.n)
      if (m.v === 1 && m.options && typeof m.options === 'object') begin(m as RunnerBegin)
      else if (typeof m.do === 'string') void act(m as RunnerAction)
    },
    heldBy: device => say({ by: device }),
    terminate: () => emit({ type: 'turn-end', status: 'stopped' }),
    fail: error => emit({ type: 'turn-end', status: 'error', error }),
  }
}
