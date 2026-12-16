export type Side = 'left' | 'right'
export const WIDGETS = ['usage', 'context', 'changes', 'terminals', 'clock'] as const
export type Widget = typeof WIDGETS[number]
export interface Placement {
  sidebar: Side
  tools: Side
  strip: Side
  dock: 'top' | 'bottom'
}

export interface Workbench extends Placement {
  widgets: Widget[]
  statusBar: 'top' | 'bottom'
}

export function workbenchOf(value?: unknown): Workbench {
  const v = value as Partial<Workbench> | null
  const widgets = Array.isArray(v?.widgets)
    ? [...new Set(v.widgets.filter(id => WIDGETS.includes(id)))]
    : []
  return {
    widgets,
    statusBar: v?.statusBar === 'top' ? 'top' : 'bottom',
    sidebar: v?.sidebar === 'right' ? 'right' : 'left',
    tools: v?.tools === 'left' ? 'left' : 'right',
    strip: v?.strip === 'left' ? 'left' : 'right',
    dock: v?.dock === 'top' ? 'top' : 'bottom',
  }
}
