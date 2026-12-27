import type { Surface } from '../../../../app/utils/surface'
import ServerKeyNote from '@/components/ServerKeyNote.vue'
import AccessGroup from '@/components/envs/AccessGroup.vue'
import { useSession } from '@/stores/session'

/** A browser on someone's computer, while the machines are reached from the server. */
export const SURFACE: Surface = {
  projects: false,
  desktopViewer: false,
  keyFiles: false,
  loreClient: false,
  keyNote: ServerKeyNote,
  adds: () => useSession().admin,
  access: AccessGroup,
}
