/** Bundled mobile plugins. Only known IDs are saved, and each requires an explicit opt-in. */
export const plugins = [
  {
    id: 'mission-control',
    name: 'Mission Control',
    description: 'Track agents and review results across projects.',
  },
] as const

export type PluginId = typeof plugins[number]['id']

export function enabledPlugins(saved: unknown): PluginId[] {
  return plugins.filter(p => Array.isArray(saved) && saved.includes(p.id)).map(p => p.id)
}
