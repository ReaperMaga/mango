import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'

/**
 * Commit messages being written, one per folder (the desktop's `repo.message`): kept until they are committed, and
 * across a restart, because iOS ends an app in the background at any time.
 */
const STORAGE_KEY = 'mango.commitDrafts'
const SAVE_MS = 400

interface CommitDrafts {
  drafts: Readonly<Record<string, string>>
  /** The message a merge under way put into the field, by folder: gone again with the merge unless it was changed. */
  offered: Readonly<Record<string, string>>
  load: () => Promise<void>
  set: (path: string, text: string) => void
  /** `text` was committed. What was written meanwhile stays. */
  committed: (path: string, text: string) => void
  /** A merge brings its message to an empty field, once; null: no merge is under way (any more). */
  offer: (path: string, message: string | null) => void
}

const without = (all: Readonly<Record<string, string>>, path: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== path))
const strings = (v: unknown): Record<string, string> =>
  (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1])) : {})

let loading: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | null = null

export const useCommitDrafts = create<CommitDrafts>()((set, get) => {
  const change = (next: Partial<Pick<CommitDrafts, 'drafts' | 'offered'>>) => {
    set(next)
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      // What is saved is read first, or saving one folder's message would drop the others'.
      void get().load()
        .then(() => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ drafts: get().drafts, offered: get().offered })))
        .catch(() => { /* kept for this session only */ })
    }, SAVE_MS)
  }
  return {
    drafts: {},
    offered: {},
    load() {
      loading ??= AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
        const saved = raw ? JSON.parse(raw) as { drafts?: unknown; offered?: unknown } : null
        set(now => ({ drafts: { ...strings(saved?.drafts), ...now.drafts }, offered: { ...strings(saved?.offered), ...now.offered } }))
      }).catch(() => { /* unreadable: start empty */ })
      return loading
    },
    set: (path, text) => change({ drafts: text ? { ...get().drafts, [path]: text } : without(get().drafts, path) }),
    committed(path, text) {
      if ((get().drafts[path] ?? '').trim() === text.trim()) change({ drafts: without(get().drafts, path), offered: without(get().offered, path) })
    },
    offer(path, message) {
      const { drafts, offered } = get()
      const draft = drafts[path] ?? ''
      if (message === null) {
        if (offered[path] === undefined) return
        change({ offered: without(offered, path), ...(draft === offered[path] ? { drafts: without(drafts, path) } : {}) })
      } else if (offered[path] !== message) {
        change({ offered: { ...offered, [path]: message }, ...(draft.trim() ? {} : { drafts: { ...drafts, [path]: message } }) })
      }
    },
  }
})
