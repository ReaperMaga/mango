import type { Ref } from 'vue'
import { useWorkspace } from '~/stores/workspace'
import { envOf, syncEnv } from '~/utils/remoteChats'
import { syncRunsEnv } from '~/utils/remoteRuns'
import type { EnvRemote } from '~/types/ipc'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'

/** Look again at most this often per environment (each look is one SSH round trip). */
const MIN_GAP_MS = 20_000
/** While the window is in front, look this often anyway: another computer may be working. */
const EVERY_MS = 60_000
/**
 * While a run the environment's coordinator drives is on screen (its Orchestrator tab, or one of its team's chats in a
 * pane), its environment is looked at this often, and only that one: the team's work shows as it happens.
 */
const WATCH_MS = 5_000

/**
 * Keep the open remote projects' chats (and Orchestrator runs, `utils/remoteRuns.ts`) in step with the copies their environments keep
 * (`utils/remoteChats.ts`): when a project opens, when the window comes back to the front,
 * and once a minute while it is in front. Call once, from setup; nothing happens before `ready`
 * (chats and projects loaded).
 */
export function useRemoteChatSync(ready: Ref<boolean>) {
  const ws = useWorkspace()
  const last = new Map<string, number>()

  const envs = (): EnvRemote[] => {
    if (!ready.value) return []
    const seen = new Map<string, EnvRemote>()
    for (const p of ws.openProjects) {
      const e = envOf(p.path)
      if (e) seen.set(`${e.hostId}/${e.instance}`, e)
    }
    return [...seen.values()]
  }

  /** `back`: the person came back to this window. */
  const look = (force = false, back = false) => {
    const threads = useThreads()
    const now = Date.now()
    for (const e of envs()) {
      const key = `${e.hostId}/${e.instance}`
      if (!force && now - (last.get(key) ?? 0) < MIN_GAP_MS) continue
      last.set(key, now)
      // Turns that run there by themselves and nobody follows; the one on screen is followed where the person is.
      void syncEnv(e).then(() => threads.resumeRuns(e, back))
      // Orchestrator runs kept there too, in the same look.
      void syncRunsEnv(e)
    }
  }

  // A newly opened remote project: its environment is looked at right away.
  watch(() => envs().map(e => `${e.hostId}/${e.instance}`).join('\n'), (now, before) => {
    const had = new Set((before ?? '').split('\n'))
    for (const key of now.split('\n')) if (key && !had.has(key)) last.delete(key)
    look()
  }, { immediate: true })

  /** Environments with a run their coordinator drives that is on screen now. */
  const watched = (): EnvRemote[] => {
    const orch = useOrchestrator()
    const threads = useThreads()
    const shown = threads.panes.map(p => p.threadId).filter((x): x is string => !!x)
    const out = new Map<string, EnvRemote>()
    for (const o of orch.runs) {
      if (!orch.inEnvironment[o.id]) continue
      const e = envOf(o.projectPath)
      if (!e) continue
      const onScreen = shown.some(id => parseOrchestratorTab(id)?.projectPath === o.projectPath || orch.runOfChat(id)?.run.id === o.id)
      if (onScreen) out.set(`${e.hostId}/${e.instance}`, e)
    }
    const slices = useSlices()
    for (const run of slices.runs) {
      const e = slices.held[run.id] ? envOf(run.projectPath) : null
      if (e && shown.some(id => parseOrchestratorTab(id)?.projectPath === run.projectPath || slices.ofChat(id)?.run.id === run.id)) out.set(`${e.hostId}/${e.instance}`, e)
    }
    return [...out.values()]
  }
  const watchTimer = setInterval(() => {
    if (!ready.value || document.hidden) return
    const now = Date.now()
    for (const e of watched()) {
      const key = `${e.hostId}/${e.instance}`
      if (now - (last.get(key) ?? 0) < WATCH_MS - 500) continue
      last.set(key, now)
      void syncEnv(e)
      void syncRunsEnv(e)
    }
  }, WATCH_MS)

  const onFocus = () => look(false, true)
  const onVisible = () => { if (!document.hidden) look() }
  const timer = setInterval(() => { if (!document.hidden && document.hasFocus()) look() }, EVERY_MS)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisible)
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearInterval(watchTimer)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisible)
  })
}
