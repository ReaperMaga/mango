import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Thread } from '~/types/chat'
import type { RelayCursor } from '~/agents/relay'
import { backend } from '@/remote'
import { envOf } from '@/remote/chatSyncCore'
import type { EnvRemote } from '@/remote/types'

/** Turns that run in their environment by themselves, as this phone knows them (the desktop's `app/agents/chatRun.ts`). */

const ID_KEY = 'mango.deviceId'
const DUE_KEY = 'mango.runsToStop'
let device: Promise<string> | null = null

/** This phone among the devices that open an environment: which of them has a run is written down there. */
export function deviceId(): Promise<string> {
  device ??= (async () => {
    const fresh = `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    try {
      const saved = await AsyncStorage.getItem(ID_KEY)
      if (saved && /^[a-z0-9-]{8,40}$/.test(saved)) return saved
      await AsyncStorage.setItem(ID_KEY, fresh)
    } catch { /* this session's own */ }
    return fresh
  })()
  return device
}

/** Where to go on reading a chat's run: the earliest line a sub-agent's chat still lacks, or the chat itself. */
export function runCursor(t: Thread, others: Thread[]): RelayCursor {
  const run = t.run!
  let from: RelayCursor = { seen: run.seen, at: run.at }
  for (const s of others) if (s.parentId && s.run?.id === run.id && s.run.seen < from.seen) from = { seen: s.run.seen, at: s.run.at }
  return from
}

interface Due extends EnvRemote { runId: string }
let writing: Promise<unknown> = Promise.resolve()
function changeDue(change: (list: Due[]) => Due[]): Promise<Due[]> {
  const next = writing.then(async () => {
    let list: Due[] = []
    try {
      const saved = JSON.parse(await AsyncStorage.getItem(DUE_KEY) || '[]')
      if (Array.isArray(saved)) list = saved.filter(d => d && typeof d.runId === 'string' && typeof d.hostId === 'string' && typeof d.instance === 'string')
    } catch { /* none */ }
    const after = change(list).slice(-100)
    if (after.length !== list.length) await AsyncStorage.setItem(DUE_KEY, JSON.stringify(after)).catch(() => {})
    return after
  })
  writing = next.catch(() => {})
  return next
}

/** End a run in its environment; one that cannot be reached now is ended when it can (`stopDue`), also after a restart. */
export async function stopChatRun(at: EnvRemote, runId: string): Promise<void> {
  if (!backend.chatRuns) return
  await changeDue(list => [...list.filter(d => d.runId !== runId), { hostId: at.hostId, instance: at.instance, runId }])
  await backend.chatRuns.stop(at, runId)
  await changeDue(list => list.filter(d => d.runId !== runId))
}

export function stopRunOf(t: Thread): void {
  const at = envOf(t.projectPath)
  if (at && t.run) void stopChatRun(at, t.run.id).catch(() => {})
}

/** End the runs the person stopped while their environment was out of reach. */
export async function stopDue(): Promise<void> {
  if (!backend.chatRuns) return
  for (const d of await changeDue(list => list)) await stopChatRun(d, d.runId).catch(() => {})
}
