import type { Component } from 'vue'

/**
 * What the place the shared screens run in can do. The desktop can do all of it; Mango Cloud's dashboard runs the same
 * environment components in a browser, on a computer that is not the one signing in to the machines, and has its own copy
 * of this file (`server/dashboard/shims/utils/surface.ts`). Ask here instead of asking where the code runs.
 */
export interface Surface {
  /** Projects and chats live here: an environment's projects open, and new chats have defaults. */
  projects: boolean
  /** A tunnel from an environment ends on the computer the person sits at, so its desktop can be shown. */
  desktopViewer: boolean
  /** SSH signs in from this computer, so a key file on it can be picked. */
  keyFiles: boolean
  /** The `lore` client and its saved servers are on this computer. */
  loreClient: boolean
  /** Shown where a form asks how to sign in to a machine: the public key that has to be on it. */
  keyNote: Component | null
  /** This person may add machines and join shared environments: their own Mango, or an admin of the server. */
  adds: () => boolean
  /** Shown on an environment's page, given its `host`: who else here may use it. */
  access: Component | null
}

export const SURFACE: Surface = {
  projects: true,
  desktopViewer: true,
  keyFiles: true,
  loreClient: true,
  keyNote: null,
  adds: () => true,
  access: null,
}
