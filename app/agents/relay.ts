import type { AgentEvent, AgentRun, AgentTransport, SpawnHandlers } from '~/agents/types'
import type { RunnerAction, RunnerBegin, RunnerHold, RunnerLine } from '~/chatRunner/protocol'
import type { RuleSets } from '~/utils/approvalRules'

/**
 * Mango's side of a turn that runs in a remote project's environment by itself (`chatRunner/protocol.ts`): an
 * `AgentRun` like an adapter's, whose events come from the runner's output there. It can start one, or go on with one
 * from where a chat stopped reading it (`cursor`), after Mango was closed or on another device. Used by the desktop
 * (`agents/index.ts`) and the phone (`mobile/src/agents/run.ts`); plain TypeScript, types only from `~/…`.
 */

/** How far a chat has read its run: the lines applied to it, and the byte after the last of them. */
export interface RelayCursor { seen: number; at: number }

export interface RelayOptions {
  /** This device, as the run's folder names who has it. */
  device: string
  cursor: RelayCursor
  /** What to run; left out when attaching to a run that has begun. */
  begin?: Omit<RunnerBegin, 'v' | 'n' | 'device'>
  /** Start or attach, streaming the output from `cursor.at`. `kill` ends the run there, `closeStdin` is not used. */
  open(handlers: SpawnHandlers): Promise<AgentTransport>
  /** Let go of the connection; the run goes on. */
  detach(): void
  /** End the run's processes there, when it does not do so itself. */
  stop(): Promise<unknown>
  /** The line about to be applied: kept with the chat, in the same save as what it does. */
  onCursor(cursor: RelayCursor): void
  onSteerReady(): void
  /** The agent took a steered message (line `i`): what it does next answers that one. */
  onSteered(i: number): void
  /** The person answered this approval or question, here or on another device. */
  onSettled(id: string, allow: boolean): void
  /** Another device may have taken the run: whether this one still has it. */
  stillMine(): Promise<boolean>
  /** Another device has the run now: this one stops following it, and the turn has no end here. */
  onTaken(): void
  /** Resolves once the chat is saved with the turn's end. */
  saved(): Promise<unknown>
  /** `i`: its line; `at`: when a turn that was read later ended. */
  emit(event: AgentEvent, i: number, at?: number): void
}

export interface RelayRun extends AgentRun {
  setRules(rules: RuleSets): void
  /** Stop following the run without ending it (the window closes). */
  leave(): void
}

/** As `HOLD_EVERY_MS` in `chatRunner/protocol.ts` (types only from there). */
const HOLD_MS = 20_000
/** A stop the runner did not carry out by then ends its processes instead. */
const STOP_MS = 8000
const OUTPUT_MS = 15_000
/** After the turn's end was saved the runner exits; the connection is let go at the latest then. */
const LINGER_MS = 15_000

/** Bytes of a line as UTF-8 (`TextEncoder` is not in every engine this runs in). Lone surrogates are escaped in JSON. */
export function lineBytes(s: string): number {
  let n = 1
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++ }
    else n += 3
  }
  return n
}

let made = 0
const actionId = () => `${Date.now().toString(36)}-${(++made).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function relayRun(o: RelayOptions): RelayRun {
  let transport: AgentTransport | null = null
  let { seen, at } = o.cursor
  let lost = false
  /** The turn ended, was taken by another device or left: nothing more is applied. */
  let over = false
  let interrupted = false
  let lastErr = ''
  let killTimer: ReturnType<typeof setTimeout> | undefined
  /** Sent and not acknowledged, in order: a connection that dies takes what was on its way along. */
  const owed = new Map<string, string>()
  const steers = new Map<string, (ok: boolean) => void>()
  const outputs = new Map<string, (text: string | null) => void>()

  // The line break first ends what a dying connection left of an earlier line in the runner's input.
  const write = (json: string) => { if (transport && !lost) transport.write(`\n${json}`).catch(() => {}) }
  const post = (n: string, message: object) => {
    const json = JSON.stringify(message)
    owed.set(n, json)
    write(json)
    return n
  }
  type Act = RunnerAction extends infer A ? A extends { n: string } ? Omit<A, 'n'> : never : never
  const act = (a: Act) => { const n = actionId(); return post(n, { n, ...a }) }

  const hold = setInterval(() => {
    const line: RunnerHold = { do: 'hold', device: o.device }
    if (transport && !over) write(JSON.stringify(line))
  }, HOLD_MS)

  /** Nothing more comes of this run here. */
  const close = () => {
    over = true
    clearInterval(hold)
    clearTimeout(killTimer)
    for (const done of steers.values()) done(false)
    for (const done of outputs.values()) done(null)
    steers.clear()
    outputs.clear()
  }

  const end = (e: Extract<AgentEvent, { type: 'turn-end' }>, read: boolean, endedAt?: number) => {
    if (over) return
    close()
    owed.clear()
    o.emit(e, seen, endedAt)
    // The end is in the chat: once that is saved the run's files are not needed.
    if (read) void o.saved().then(() => act({ do: 'bye' }), () => {})
    setTimeout(() => o.detach(), read ? LINGER_MS : 0)
  }

  let checking = false
  const taken = async () => {
    if (checking) return
    checking = true
    const mine = await o.stillMine().catch(() => true)
    checking = false
    if (mine || over) return
    close()
    o.detach()
    o.onTaken()
  }

  const onLine = (line: string) => {
    if (!line) return
    at += lineBytes(line)
    let m: RunnerLine
    try { m = JSON.parse(line) } catch { return }
    if (over || typeof m?.i !== 'number' || m.i <= seen) return
    seen = m.i
    o.onCursor({ seen, at })
    if ('e' in m) {
      if (m.e.type === 'turn-end') end(m.e, true, m.at)
      else o.emit(m.e, m.i)
    } else if ('ack' in m) owed.delete(m.ack)
    else if ('ready' in m) o.onSteerReady()
    else if ('settled' in m) o.onSettled(m.settled, m.allow)
    else if ('steered' in m) {
      const done = steers.get(m.steered)
      steers.delete(m.steered)
      if (m.ok) o.onSteered(m.i)
      done?.(m.ok)
    } else if ('output' in m) {
      outputs.get(m.output)?.(m.text)
      outputs.delete(m.output)
    } else if ('by' in m && m.by !== o.device) void taken()
  }

  const handlers: SpawnHandlers = {
    onLine,
    onStderr: (line) => { if (line.trim()) lastErr = line.trim() },
    onExit() {
      // Without a word from the runner: it was killed, its environment restarted, or it never got going.
      end({ type: 'turn-end', status: interrupted ? 'stopped' : 'error', ...(interrupted ? {} : { error: lastErr.replace(/^Mango: /, '') || 'The agent stopped unexpectedly.' }) }, false)
    },
    onConnection(state) {
      lost = state === 'lost'
      if (!lost) for (const json of owed.values()) write(json)
    },
  }

  if (o.begin) {
    const n = actionId()
    post(n, { v: 1, n, device: o.device, ...o.begin } satisfies RunnerBegin)
  } else act({ do: 'hello' })

  o.open(handlers).then((t) => {
    transport = t
    if (over) return o.detach()
    for (const json of owed.values()) write(json)
  }, (err) => {
    end({ type: 'turn-end', status: 'error', error: err instanceof Error ? err.message : String(err) }, false)
  })

  return {
    respondApproval: (id, allow) => { act({ do: 'approval', id, allow }) },
    answerQuestion: (id, answers) => { act({ do: 'answer', id, answers }) },
    steer(input) {
      if (over || interrupted) return Promise.resolve(false)
      return new Promise(resolve => steers.set(act({ do: 'steer', input }), resolve))
    },
    interrupt() {
      if (over || interrupted) return
      interrupted = true
      act({ do: 'interrupt' })
      killTimer = setTimeout(() => {
        o.stop().catch(() => {})
        end({ type: 'turn-end', status: 'stopped' }, false)
      }, STOP_MS)
    },
    stopTask: (id) => { act({ do: 'stopTask', id }) },
    wrapUp: () => { act({ do: 'wrapUp' }) },
    taskOutput(id) {
      if (over) return Promise.resolve(null)
      return new Promise((resolve) => {
        const n = act({ do: 'taskOutput', id })
        outputs.set(n, resolve)
        setTimeout(() => { if (outputs.delete(n)) resolve(null) }, OUTPUT_MS)
      })
    },
    setRules: (rules) => { act({ do: 'rules', rules }) },
    leave() {
      if (over) return
      close()
      o.detach()
    },
  }
}
