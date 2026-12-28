import type { Ref } from 'vue'
import type { UnlistenFn } from '@tauri-apps/api/event'
import type { Attachment } from '~/types/chat'
import { call, isTauri, pickFiles } from '~/composables/useBackend'
import { elementAt, pluginTakesDrop } from '~/plugin-host/ui/fileDrops'
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, blobToBase64, formatSize, makeThumb, pastedName } from '~/utils/attachments'
import { baseName } from '~/utils/paths'

/** File picker, paste and native drops for chat messages and Orchestrator drafts. */
export function useAttachmentInput(
  attachments: Ref<Attachment[]>,
  ta: Ref<HTMLTextAreaElement | null>,
  formEl: Ref<HTMLElement | null>,
  options: { disabled?: () => boolean; retryable?: boolean; changed?: () => void; prepare?: (file: Attachment) => Promise<Attachment> } = {},
) {
  const { t } = useI18n()
  /** Files on their way into the store, shown as placeholders. */
  const pending = ref<{ key: number; name: string }[]>([])
  let pendingKey = 0
  const attachError = ref<string | null>(null)
  const fileInput = ref<HTMLInputElement | null>(null)
  type Job = { name: string; store: () => Promise<Attachment>; prepared?: Attachment }
  const failed = shallowRef<Job[]>([])
  function retry() {
    const jobs = failed.value
    failed.value = []
    void attach(jobs)
  }
  const dropping = ref(false)

  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

  async function attach(jobs: Job[]) {
    if (!jobs.length || unmounted || options.disabled?.()) return
    attachError.value = null
    const room = Math.max(0, MAX_ATTACHMENTS - attachments.value.length - pending.value.length)
    if (jobs.length > room) attachError.value = t('chat.composer.tooMany', { n: MAX_ATTACHMENTS })
    await Promise.all(jobs.slice(0, room).map(async (job) => {
      const key = ++pendingKey
      pending.value = [...pending.value, { key, name: job.name }]
      options.changed?.()
      try {
        const a = job.prepared ?? await job.store()
        if (options.retryable) job.prepared = a
        if (unmounted && options.retryable) return
        const file = options.prepare ? await options.prepare(a) : a
        if (unmounted && options.retryable) return
        attachments.value = [...attachments.value, file]
      } catch (e) {
        if (options.retryable) failed.value = [...failed.value.slice(1 - MAX_ATTACHMENTS), job]
        attachError.value = t('chat.composer.attachFailed', { name: job.name, error: errText(e) })
      } finally {
        pending.value = pending.value.filter(p => p.key !== key)
        options.changed?.()
      }
    }))
    ta.value?.focus()
  }

  /** Bytes from the clipboard or the browser's file input. */
  const fromFile = (file: File, index: number) => {
    const name = pastedName(file, index)
    return {
      name,
      store: async (): Promise<Attachment> => {
        if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(t('chat.composer.tooBig', { size: formatSize(file.size), limit: formatSize(MAX_ATTACHMENT_BYTES) }))
        const data = await blobToBase64(file)
        const info = await call('attachment_save', { name, data })
        return { ...info, thumb: await makeThumb(info.mime, data) }
      },
    }
  }

  /** A file on disk, picked natively or dropped on the window. */
  const fromPath = (path: string) => ({
    name: baseName(path),
    store: async (): Promise<Attachment> => {
      const info = await call('attachment_import', { path })
      const thumb = info.mime.startsWith('image/') ? await makeThumb(info.mime, await call('attachment_read', { path: info.path })) : undefined
      return { ...info, thumb }
    },
  })

  function removeAttachment(id: string) {
    attachments.value = attachments.value.filter(a => a.id !== id)
    options.changed?.()
    ta.value?.focus()
  }

  /** Pasting files (a screenshot, files copied in the file manager) attaches them; pasted text stays text. */
  function onPaste(e: ClipboardEvent) {
    const data = e.clipboardData
    const files = [...(data?.files ?? [])]
    if (!files.length || data?.getData('text/plain')) return
    e.preventDefault()
    void attach(files.map(fromFile))
  }

  async function pick() {
    if (!isTauri()) {
      fileInput.value?.click()
      return
    }
    try {
      void attach((await pickFiles()).map(fromPath))
    } catch (e) {
      attachError.value = errText(e)
    }
  }

  function onFileInput(e: Event) {
    const input = e.target as HTMLInputElement
    void attach([...(input.files ?? [])].map(fromFile))
    input.value = ''
  }

  /*
   * Dropping files from the OS. The desktop webview takes HTML5 drag and drop over (AGENTS.md),
   * so this listens to the window's own drop events and checks whether they land on the
   * nearest [data-drop-zone] or the input area itself.
   */
  let unlistenDrop: UnlistenFn | undefined
  let unmounted = false
  function overZone(pos: { x: number; y: number }) {
    const zone = (formEl.value?.closest('[data-drop-zone]') ?? formEl.value) as HTMLElement | null
    if (!zone) return false
    // A scroll container or dialog may cover part of the zone. Only the visible input takes the drop, and not a plugin's part of it.
    const there = elementAt(pos)
    return zone.contains(there) && !pluginTakesDrop(there)
  }
  onMounted(async () => {
    if (!isTauri()) return
    const { getCurrentWebview } = await import('@tauri-apps/api/webview')
    const off = await getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      if (p.type === 'leave') dropping.value = false
      else if (p.type === 'enter' || p.type === 'over') dropping.value = overZone(p.position)
      else if (p.type === 'drop') {
        const hit = overZone(p.position)
        dropping.value = false
        if (hit) void attach(p.paths.map(fromPath))
      }
    })
    if (unmounted) off()
    else unlistenDrop = off
  })
  onBeforeUnmount(() => {
    unmounted = true
    unlistenDrop?.()
  })

  let attachErrorTimer: ReturnType<typeof setTimeout> | undefined
  watch(attachError, (msg) => {
    clearTimeout(attachErrorTimer)
    if (msg) attachErrorTimer = setTimeout(() => (attachError.value = null), 8000)
  })
  onBeforeUnmount(() => clearTimeout(attachErrorTimer))

  return { failed, retry, pending, attachError, fileInput, dropping, pick, onFileInput, onPaste, removeAttachment }
}
