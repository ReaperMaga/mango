/** Attribution only. Instructions live in the editable goal snapshot. */
export interface RunSource {
  kind: 'chat' | 'issue' | 'planner' | 'ci' | 'plugin'
  id: string
  title: string
  url?: string
  pluginId?: string
  repo?: string
  branch?: string
  revision?: string
}
