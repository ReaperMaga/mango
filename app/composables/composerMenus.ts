/** The menus of a chat's composer that a shortcut opens. */
export type ComposerMenu = 'model' | 'effort' | 'mode'

/**
 * The composers in view, by the pane they are in, so that a shortcut can open the menus of the active one. A pane that
 * shows something else, or a chat nobody writes in, has none.
 */
export const composers = new Map<string, { openMenu: (menu: ComposerMenu) => void }>()
