import type { Key } from '@/i18n'

/** What the switch says about it, and where else it opens once it is on. */
interface Words { about: Key; whenOn: Key }

/** Bundled mobile plugins. Only known IDs are saved, and each requires an explicit opt-in. */
export const plugins = [
  {
    id: 'mission-control',
    name: 'Mission Control',
    about: 'm.device.missionControl',
    whenOn: 'm.device.missionControlOn',
  },
] as const satisfies ReadonlyArray<{ id: string; name: string } & Words>

export type PluginId = typeof plugins[number]['id']

export function enabledPlugins(saved: unknown): PluginId[] {
  return plugins.filter(p => Array.isArray(saved) && saved.includes(p.id)).map(p => p.id)
}
