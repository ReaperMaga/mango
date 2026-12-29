import type { AgentId, Thread } from '~/types/chat'
import type { EnvRemote } from '~/types/ipc'
import type { RelayCursor } from '~/agents/relay'
import { call } from '~/composables/useBackend'
import { computerId } from '~/utils/remoteRuns'
import { parseEnvPath } from '~/utils/envPath'

/**
 * This computer's connection to the turns that run in remote environments by themselves (`chatRunner/protocol.ts`,
 * `src-tauri/src/chat_runs.rs`): starting one, attaching to one again, ending one. What is said over it is
 * `agents/relay.ts`; what a chat remembers of its run is `Thread.run`.
 */

const placeOf = (t: Thread): EnvRemote | null => {
  const at = parseEnvPath(t.projectPath)
  return at ? { hostId: at.hostId, instance: at.instance } : null
}

export async function startChatRun(remote: EnvRemote, runId: string, agent: AgentId, cwd: string) {
  return call('chat_run_start', { remote, runId, agent, cwd })
}

/** Where to go on reading a chat's run: the earliest line a sub-agent's chat still lacks, or the chat itself. */
export function runCursor(t: Thread, subs: Thread[]): RelayCursor {
  let from: RelayCursor = { seen: t.run!.seen, at: t.run!.at }
  for (const s of subs) if (s.run?.id === t.run!.id && s.run.seen < from.seen) from = { seen: s.run.seen, at: s.run.at }
  return from
}

/** Take the chat's run for this computer and follow it. Rejects when its environment is out of reach. */
export async function attachChatRun(t: Thread, cursor: RelayCursor, force: boolean) {
  const remote = placeOf(t)
  if (!remote || !t.run) return { state: 'gone' as const, id: null }
  return call('chat_run_attach', { remote, runId: t.run.id, device: computerId(), out: cursor.at, force })
}

export async function stillHeld(remote: EnvRemote, runId: string) {
  const by = await call('chat_run_holder', { remote, runId })
  return !by || by === computerId()
}

/* ---------- ending one, also when its environment is out of reach ---------- */

const LS_KEY = 'mango.runsToStop'
interface Due extends EnvRemote { runId: string }

function due(): Due[] {
  try {
    const list = JSON.parse(localStorage.getItem(LS_KEY) || '[]')
    return Array.isArray(list) ? list.filter(d => d && typeof d.runId === 'string' && typeof d.hostId === 'string' && typeof d.instance === 'string') : []
  } catch { return [] }
}
function keep(list: Due[]) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(-100))) } catch { /* storage unavailable */ }
}

/** End a run in its environment. One that cannot be reached now is ended when it can (`stopDue`), also after a restart. */
export async function stopChatRun(remote: EnvRemote, runId: string) {
  keep([...due().filter(d => d.runId !== runId), { hostId: remote.hostId, instance: remote.instance, runId }])
  await call('chat_run_stop', { remote, runId })
  keep(due().filter(d => d.runId !== runId))
}

export async function stopRunOf(t: Thread) {
  const remote = placeOf(t)
  if (remote && t.run) await stopChatRun(remote, t.run.id).catch(() => {})
}

/** End the runs the person stopped while this environment was out of reach. */
export async function stopDue(env: EnvRemote) {
  for (const d of due()) if (d.hostId === env.hostId && d.instance === env.instance) await stopChatRun(env, d.runId).catch(() => {})
}
