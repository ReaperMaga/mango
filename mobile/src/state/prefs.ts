import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import type { NotifyPrefs } from '~/utils/notifications'
import type { AgentId } from '~/types/chat'
import { DEFAULT_PREFS, normalizePrefs, withChatDefaults, type AppPrefs } from './prefsModel'

/** Settings that shape chats and notifications, kept in AsyncStorage like the appearance choice. */
const STORAGE_KEY = 'mango.prefs'

interface PrefsState extends AppPrefs {
  loaded: boolean
  load: () => Promise<void>
  set: <K extends keyof AppPrefs>(key: K, value: AppPrefs[K]) => void
  /** What `agent`'s new chats start with; empty values leave it to the agent. */
  setChatDefaults: (agent: AgentId, model: string, effort: string) => void
  setNotify: <K extends keyof NotifyPrefs>(key: K, value: NotifyPrefs[K]) => void
  /** Takes a project off Home, on this device only. */
  closeProject: (path: string) => void
  /** Puts closed projects back on Home. */
  reopenProjects: (paths: readonly string[]) => void
}

let loading: Promise<void> | null = null

export const usePrefs = create<PrefsState>()((set, get) => {
  const save = () => {
    const { loaded: _l, load: _a, set: _b, setChatDefaults: _d, setNotify: _c, closeProject: _e, reopenProjects: _f, ...prefs } = get()
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)).catch(() => { /* kept for this session only */ })
  }
  return {
    ...DEFAULT_PREFS,
    loaded: false,
    load() {
      loading ??= AsyncStorage.getItem(STORAGE_KEY)
        .then((raw) => {
          let saved: unknown = null
          try { saved = raw ? JSON.parse(raw) : null } catch { /* unreadable: start from the defaults */ }
          const p = normalizePrefs(saved)
          set({ ...p, loaded: true })
        })
        .catch(() => set({ loaded: true }))
      return loading
    },
    set(key, value) {
      set({ [key]: value } as Partial<PrefsState>)
      save()
    },
    setChatDefaults(agent, model, effort) {
      set({ chatDefaults: withChatDefaults(get().chatDefaults, agent, model, effort) })
      save()
    },
    setNotify(key, value) {
      set({ notify: { ...get().notify, [key]: value } })
      save()
    },
    closeProject(path) {
      set({ closedProjects: { ...get().closedProjects, [path]: Date.now() } })
      save()
    },
    reopenProjects(paths) {
      const closed = get().closedProjects
      if (!paths.some(p => p in closed)) return
      set({ closedProjects: Object.fromEntries(Object.entries(closed).filter(([path]) => !paths.includes(path))) })
      save()
    },
  }
})
