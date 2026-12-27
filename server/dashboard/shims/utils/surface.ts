import type { Surface } from '../../../../app/utils/surface'
import ServerKeyNote from '@/components/ServerKeyNote.vue'

/** A browser on someone's computer, while the machines are reached from the server. */
export const SURFACE: Surface = {
  projects: false,
  desktopViewer: false,
  keyFiles: false,
  loreClient: false,
  keyNote: ServerKeyNote,
}
