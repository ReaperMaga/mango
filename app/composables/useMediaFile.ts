import { call } from '~/composables/useBackend'
import type { FileBytes } from '~/types/ipc'
import { base64Text, mediaKind, mediaMime, mediaObjectUrl, revokeMediaUrl, svgSize, svgUrl, type MediaKind } from '~/utils/imageFiles'

/** A project file as a viewer shows it: a picture, SVG (as a data URL), video or sound. */
export interface LoadedMedia {
  kind: MediaKind
  src: string
  vector: boolean
  intrinsic: { width: number, height: number } | null
  /** Bytes on disk. */
  size: number
}

export interface MediaSource {
  projectPath: string
  file: string
}

const reason = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)).trim()

/**
 * Read the media file `source()` names from the project (as the Files view reads a file tab)
 * and keep its object URL alive while shown. `load()` reads it again; leaving the page or
 * changing the file releases the last URL. `readBytes` reads the bytes somewhere else (a
 * commit's version, not the working copy).
 */
export function useMediaFile(source: () => MediaSource | null, readBytes?: (at: MediaSource) => Promise<FileBytes>) {
  const { t } = useI18n()
  const item = shallowRef<LoadedMedia | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let token = 0
  let objectUrl: string | null = null

  function release() {
    revokeMediaUrl(objectUrl)
    objectUrl = null
  }

  const bytesOf = (at: MediaSource) => (readBytes ?? ((where: MediaSource) => call('fs_read_bytes', { root: where.projectPath, file: where.file })))(at)

  async function load() {
    const mine = ++token
    const at = source()
    const kind = at ? mediaKind(at.file) : null
    release()
    item.value = null
    error.value = null
    if (!at || !kind) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      if (kind === 'svg' && !readBytes) {
        const r = await call('fs_read_file', { root: at.projectPath, file: at.file })
        if (mine !== token) return
        if (r.text === null) {
          const name = at.file.slice(at.file.lastIndexOf('/') + 1)
          throw new Error(r.tooLarge ? t('files.editor.tooLarge', { name }) : t('files.editor.binary', { name }))
        }
        item.value = { kind, src: svgUrl(r.text), vector: true, intrinsic: svgSize(r.text), size: r.size }
      } else {
        const b = await bytesOf(at)
        if (mine !== token) return
        const mime = mediaMime(at.file)
        if (kind === 'svg') {
          const text = base64Text(b.data)
          item.value = { kind, src: svgUrl(text), vector: true, intrinsic: svgSize(text), size: b.size }
        } else {
          const src = kind === 'raster' ? `data:${mime};base64,${b.data}` : mediaObjectUrl(b.data, mime)
          if (kind !== 'raster') objectUrl = src
          item.value = { kind, src, vector: false, intrinsic: null, size: b.size }
        }
      }
    } catch (e) {
      if (mine === token) error.value = reason(e)
    } finally {
      if (mine === token) loading.value = false
    }
  }

  onBeforeUnmount(() => {
    token++
    release()
  })

  return { item, loading, error, load }
}
