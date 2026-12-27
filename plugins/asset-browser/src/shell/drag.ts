/** Dragging entries onto a folder: a tile, a row or a part of the path. With the pointer alone: the desktop's webview takes HTML5 drags over. */

import { shallowRef, type ShallowRef } from 'vue'
import type { AssetHost } from '../host.ts'

export interface Drag {
  readonly count: number
  readonly x: number
  readonly y: number
  /** The folder under the pointer ('' is the top), or null: nothing would happen there. */
  readonly target: string | null
}

/** Marks an element as a folder to drop on; its value is the folder's id. */
export const DROP = 'data-ab-drop'

export interface Drags {
  readonly now: Readonly<ShallowRef<Drag | null>>
  begin(count: number, takes: (folder: string) => boolean): { move(x: number, y: number): void; end(): string | null }
}

export function createDrags(host: Pick<AssetHost, 'holdOverlay'>): Drags {
  const now = shallowRef<Drag | null>(null)
  return {
    now,
    begin(count, takes) {
      const hold = host.holdOverlay()
      document.body.classList.add('is-reordering')
      return {
        move(x, y) {
          const folder = document.elementFromPoint(x, y)?.closest(`[${DROP}]`)?.getAttribute(DROP) ?? null
          now.value = { count, x, y, target: folder !== null && takes(folder) ? folder : null }
        },
        end() {
          const target = now.value?.target ?? null
          now.value = null
          hold.dispose()
          document.body.classList.remove('is-reordering')
          return target
        },
      }
    },
  }
}
