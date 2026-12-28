import { createDropZones, type DropNode } from '~/plugin-host/fileDrop'
import { droppedOf, type Dropped } from './files'

/**
 * Files dragged over the page from outside. Who gets them is decided as on the desktop (`~/plugin-host/fileDrop.ts`): the innermost
 * element that takes files. Next to one nothing happens: a browser would leave the page and open the file.
 */
export function createDrops(failed: (e: unknown) => void) {
  const zones = createDropZones<Dropped>()
  const events = new AbortController()
  const { signal } = events
  const nodeOf = (e: Event) => (e.target instanceof Element ? e.target as unknown as DropNode : null)
  const isFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  /** Leaving one element is entering the next, but for the last one. */
  let gone: ReturnType<typeof setTimeout> | undefined

  window.addEventListener('dragover', (e) => {
    if (!isFiles(e)) return
    e.preventDefault()
    clearTimeout(gone)
    const node = nodeOf(e)
    zones.over(node)
    e.dataTransfer!.dropEffect = zones.takes(node) ? 'copy' : 'none'
  }, { signal })
  window.addEventListener('dragleave', () => {
    clearTimeout(gone)
    // `dragover` comes several times a second while they are here.
    gone = setTimeout(() => zones.over(null), 200)
  }, { signal })
  window.addEventListener('drop', (e) => {
    if (!isFiles(e)) return
    e.preventDefault()
    clearTimeout(gone)
    zones.drop(nodeOf(e), droppedOf(e.dataTransfer!))
  }, { signal })

  return {
    add: (el: HTMLElement, on: { over(inside: boolean): void; drop(files: Dropped[]): void }) => zones.add(el as unknown as DropNode, on, failed),
    dispose() {
      clearTimeout(gone)
      events.abort()
    },
  }
}
