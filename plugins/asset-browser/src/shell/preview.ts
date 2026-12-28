import { computed, onBeforeUnmount, type ComputedRef } from 'vue'
import type { Transfer } from '../data/source.ts'
import type { Entry, Info } from '../model.ts'
import type { PreviewProps } from '../preview/types.ts'
import { kindOf } from '../store/kinds.ts'
import { isPackage } from '../unity/package.ts'
import { useSession } from './session.ts'

/** What `FilePreview` is given for an entry. Thumbnails wait while something is being opened: both want the same processor. */
export function usePreview(key: () => string, entry: () => Entry | null, mode: PreviewProps['mode']): { bound: ComputedRef<PreviewProps | null>; learned: (info: Info) => void } {
  const { host, store, learned } = useSession()
  let paused = 0
  function pause() {
    paused++
    store.thumbs.pause()
    let over = false
    return () => {
      if (over) return
      over = true
      paused--
      store.thumbs.resume()
    }
  }
  /** Opening goes on for a while after the download. */
  const OPENING = 400
  const timers = new Set<ReturnType<typeof setTimeout>>()
  async function load(of: Entry, t: Transfer) {
    const resume = pause()
    try {
      return await store.content.read(key(), of, t)
    } finally {
      const timer = setTimeout(() => { timers.delete(timer); resume() }, OPENING)
      timers.add(timer)
    }
  }
  onBeforeUnmount(() => {
    for (const t of timers) clearTimeout(t)
    while (paused-- > 0) store.thumbs.resume()
  })

  // By what the preview is of: a thumbnail made meanwhile changes the entry, but nothing here.
  const same = computed(() => { const e = entry(); return e ? `${key()} ${e.id} ${e.version}` : '' })
  const bound = computed<PreviewProps | null>(() => {
    void same.value
    const e = entry()
    if (!e || e.kind !== 'file') return null
    return {
      host, mode, visible: true,
      name: e.name, kind: kindOf(e.name), size: e.size, version: `${e.id}@${e.version}`,
      load: t => load(e, t),
      neighbour: store.content.neighbourOf(key(), e),
      ...(isPackage(e.name) ? { pieces: () => store.content.pieces(key(), e) } : {}),
    }
  })
  return {
    bound,
    learned(info) {
      const e = entry()
      if (e) learned(key(), e, info)
    },
  }
}
