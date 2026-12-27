import { isTauri } from '~/composables/useBackend'
import { mockOutside } from '~/composables/mockAssets'
import { createDropZones, type FileDrop } from '../fileDrop'

/**
 * Where plugins take files dropped from the system. The window is listened to while there is such a place: the webview's own
 * drop events on the desktop, HTML5's in the browser preview, whose files get made-up paths (`mockAssets.ts`).
 */
const zones = createDropZones()
let stop: (() => void) | null = null

/** What is visible at a place of the webview's drop events. */
export const elementAt = (pos: { x: number; y: number }) =>
  document.elementFromPoint(pos.x / window.devicePixelRatio, pos.y / window.devicePixelRatio)

/** Whether a plugin takes what is dropped on this element: the chat's composer leaves it alone then. */
export const pluginTakesDrop = (el: Element | null) => zones.takes(el)

export function addFileDrop(el: HTMLElement, on: FileDrop, failed: (e: unknown) => void): () => void {
  const remove = zones.add(el, on, failed)
  stop ??= isTauri() ? listenNative() : listenPreview()
  return () => {
    remove()
    if (zones.size) return
    stop?.()
    stop = null
  }
}

function listenNative() {
  let ended = false
  let off: (() => void) | undefined
  void import('@tauri-apps/api/webview').then(async ({ getCurrentWebview }) => {
    const unlisten = await getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      if (ended) return
      if (p.type === 'leave') zones.over(null)
      else if (p.type === 'drop') zones.drop(elementAt(p.position), p.paths)
      else zones.over(elementAt(p.position))
    })
    if (ended) unlisten()
    else off = unlisten
  }).catch((e: unknown) => console.error('file drops:', e))
  return () => {
    ended = true
    off?.()
  }
}

function listenPreview() {
  const events = new AbortController()
  const on = (type: 'dragover' | 'dragleave' | 'drop', fn: (e: DragEvent) => void) =>
    window.addEventListener(type, (e) => { if (e.dataTransfer?.types.includes('Files')) fn(e) }, { signal: events.signal })
  on('dragover', (e) => {
    const el = e.target as Element | null
    zones.over(el)
    if (zones.takes(el)) e.preventDefault()
  })
  // Without a next element it left the window.
  on('dragleave', (e) => { if (!e.relatedTarget) zones.over(null) })
  on('drop', (e) => {
    const el = e.target as Element | null
    if (!zones.takes(el)) return
    e.preventDefault()
    zones.over(null)
    void mockOutside.dropped(e.dataTransfer!).then(paths => zones.drop(el, paths))
  })
  return () => events.abort()
}
