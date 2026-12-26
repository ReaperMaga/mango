import type { ComponentType } from 'react'
import type { Href } from 'expo-router'
import { Archive, Bell, Bot, Info, MessageSquare, Mic, Puzzle, Server, ServerCog, Settings2, SunMoon, type LucideProps } from 'lucide-react-native'
import type { Key } from '@/i18n'

/**
 * The settings categories under the desktop's names and in its groups (`SettingsView.vue`): the Settings screen lists
 * them, each opens its own screen, and the tab strip on every one of those screens jumps between them.
 */
export type SettingsId = 'general' | 'appearance' | 'notifications' | 'voice' | 'agents' | 'chats' | 'environments' | 'server' | 'plugins' | 'archive' | 'about'

export interface SettingsSection {
  id: SettingsId
  label: Key
  icon: ComponentType<LucideProps>
}

export const SETTINGS_GROUPS: ReadonlyArray<{ title: Key; items: readonly SettingsSection[] }> = [
  {
    title: 'settings.groups.app',
    items: [
      { id: 'general', label: 'settings.nav.general', icon: Settings2 },
      { id: 'appearance', label: 'settings.nav.appearance', icon: SunMoon },
      { id: 'notifications', label: 'settings.nav.notifications', icon: Bell },
      { id: 'voice', label: 'settings.nav.voice', icon: Mic },
    ],
  },
  {
    title: 'settings.groups.ai',
    items: [
      { id: 'agents', label: 'settings.nav.agents', icon: Bot },
      { id: 'chats', label: 'settings.nav.behavior', icon: MessageSquare },
    ],
  },
  {
    title: 'settings.groups.code',
    items: [
      { id: 'environments', label: 'settings.nav.environments', icon: Server },
      { id: 'server', label: 'settings.nav.server', icon: ServerCog },
    ],
  },
  {
    title: 'settings.groups.mango',
    items: [
      { id: 'plugins', label: 'settings.nav.plugins', icon: Puzzle },
      { id: 'archive', label: 'settings.nav.archive', icon: Archive },
      { id: 'about', label: 'm.settings.about', icon: Info },
    ],
  },
]

/** Every category in the order of the list: the tab strip's order. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = SETTINGS_GROUPS.flatMap(g => g.items)

/** Where a category lives (`src/app/settings/<id>.tsx`). */
export const settingsHref = (id: SettingsId): Href => `/settings/${id}` as Href
