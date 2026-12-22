import { call } from '~/composables/useBackend'
import type { FsEntry } from '~/types/ipc'
import { isEnvPath } from '~/utils/envPath'
import { findFiles } from '~/utils/fileFind'

/** Files kept at most, and folders read at most: a remote project's reads are a connection each. */
const MAX_FILES = 40_000
const MAX_READS = 4000
const MAX_READS_REMOTE = 80
/** What was read is used again for this long. */
const FRESH_MS = 30_000

interface Index { files: string[]; at: number; done: boolean; partial: boolean }

/**
 * "Find a file" in the Files window. The project's folders are read once a name is typed (never the ones git
 * ignores or `skip` leaves out), a few at a time, and results show as they come in.
 */
export function useFileFind(project: Ref<string | null>, skip: (e: FsEntry) => boolean) {
  const query = ref('')
  const index = shallowRef<Index | null>(null)
  let run = 0

  async function build(root: string) {
    const mine = ++run
    const files: string[] = []
    const queue = ['']
    let reads = isEnvPath(root) ? MAX_READS_REMOTE : MAX_READS
    let shown = 0
    const show = (done: boolean) => {
      if (mine === run) index.value = { files, at: Date.now(), done, partial: queue.length > 0 }
    }
    const take = (entries: FsEntry[], ahead: Set<string>) => {
      for (const e of entries) {
        if (e.ignored || e.name === 'node_modules' || skip(e)) continue
        if (!e.isDir) files.push(e.path)
        else if (!ahead.has(e.path)) queue.push(e.path)
      }
    }
    const read = async () => {
      reads--
      const got = await call('fs_list_dir', { root, dir: queue.shift()!, ahead: true }).catch(() => null)
      if (!got) return
      const ahead = new Set((got.ahead ?? []).map(a => a.dir))
      take(got.entries, ahead)
      for (const a of got.ahead ?? []) take(a.entries, ahead)
      if (Date.now() - shown > 150) { shown = Date.now(); show(false) }
    }
    const reader = async () => {
      while (mine === run && queue.length && reads > 0 && files.length < MAX_FILES) await read()
    }
    // The top folder first: it gives the others something to do.
    await read()
    await Promise.all([reader(), reader(), reader(), reader()])
    show(true)
  }

  watch(project, () => { run++; index.value = null; query.value = '' })
  watch(() => !!query.value.trim(), (on) => {
    const root = project.value
    if (!on || !root || (index.value && Date.now() - index.value.at < FRESH_MS)) return
    index.value = null
    void build(root)
  })
  onBeforeUnmount(() => { run++ })

  return {
    query,
    results: computed(() => (index.value && query.value.trim() ? findFiles(index.value.files, query.value) : [])),
    searching: computed(() => !!query.value.trim() && !index.value?.done),
    /** Not every folder was looked in. */
    partial: computed(() => !!index.value?.done && index.value.partial),
  }
}
