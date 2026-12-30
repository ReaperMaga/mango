/**
 * Keyboard shortcuts as data: the actions a key can run, their default keys, and the pure parts of
 * matching and showing them (no Vue, no stores). `composables/useShortcuts.ts` runs them;
 * Settings > Shortcuts lets the user rebind them.
 *
 * A binding is a string such as `Mod+Shift+G`: `Mod` is Cmd on macOS and Ctrl elsewhere, then the
 * optional `Alt` and `Shift`, then one key. Every binding needs `Mod`, or typing would trigger it.
 * An empty string is a binding the user cleared.
 */

import { t } from '../i18n/index.ts'

export type ShortcutGroup = 'General' | 'Layout' | 'Tabs'

/**
 * Where a shortcut works. `always`: anywhere, even in the terminal and in Settings. `app`: not in the
 * terminal (the shell gets the key), but with Settings open. `workspace`: only on the workspace, not
 * under Settings.
 */
export type ShortcutScope = 'always' | 'app' | 'workspace'

export interface ShortcutDef {
  id: string
  label: string
  /** A built-in group, or a plugin's name for the keys a plugin registered. */
  group: ShortcutGroup | (string & {})
  scope: ShortcutScope
  /** The key out of the box. */
  key: string
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { id: 'palette', get label() { return t('shell.shortcuts.labels.palette') }, group: 'General', scope: 'always', key: 'Mod+K' },
  { id: 'settings', get label() { return t('shell.shortcuts.labels.settings') }, group: 'General', scope: 'app', key: 'Mod+,' },
  { id: 'usage', get label() { return t('shell.shortcuts.labels.usage') }, group: 'General', scope: 'app', key: 'Mod+Shift+U' },
  { id: 'new-chat', get label() { return t('shell.shortcuts.labels.new-chat') }, group: 'General', scope: 'workspace', key: 'Mod+N' },
  { id: 'new-chat-worktree', get label() { return t('shell.shortcuts.labels.new-chat-worktree') }, group: 'General', scope: 'workspace', key: 'Mod+Shift+N' },
  { id: 'open-folder', get label() { return t('shell.shortcuts.labels.open-folder') }, group: 'General', scope: 'workspace', key: 'Mod+O' },
  { id: 'new-window', get label() { return t('shell.shortcuts.labels.new-window') }, group: 'General', scope: 'workspace', key: 'Mod+Alt+N' },
  // As in JetBrains IDEs; 'always', so a run can be stopped from its own tab.
  { id: 'run', get label() { return t('shell.shortcuts.labels.run') }, group: 'General', scope: 'always', key: 'Mod+Shift+F10' },
  { id: 'run-stop', get label() { return t('shell.shortcuts.labels.run-stop') }, group: 'General', scope: 'always', key: 'Mod+F2' },

  { id: 'sidebar', get label() { return t('shell.shortcuts.labels.sidebar') }, group: 'Layout', scope: 'workspace', key: 'Mod+B' },
  { id: 'tool-panel', get label() { return t('shell.shortcuts.labels.tool-panel') }, group: 'Layout', scope: 'workspace', key: 'Mod+Alt+B' },
  { id: 'terminal', get label() { return t('shell.shortcuts.labels.terminal') }, group: 'Layout', scope: 'always', key: 'Mod+`' },
  { id: 'split', get label() { return t('shell.shortcuts.labels.split') }, group: 'Layout', scope: 'workspace', key: 'Mod+\\' },
  { id: 'changes', get label() { return t('shell.shortcuts.labels.changes') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+G' },
  { id: 'files', get label() { return t('shell.shortcuts.labels.files') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+E' },
  { id: 'worktrees', get label() { return t('shell.shortcuts.labels.worktrees') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+W' },
  { id: 'links', get label() { return t('shell.shortcuts.labels.links') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+P' },
  { id: 'releases', get label() { return t('shell.shortcuts.labels.releases') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+R' },
  { id: 'actions', get label() { return t('shell.shortcuts.labels.actions') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+A' },
  { id: 'git-log', get label() { return t('shell.shortcuts.labels.git-log') }, group: 'Layout', scope: 'workspace', key: 'Mod+Alt+9' },
  { id: 'env', get label() { return t('shell.shortcuts.labels.env') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+H' },
  // As JetBrains' "Hide all tool windows": the chat alone, the chats as a rail of dots.
  { id: 'focus-mode', get label() { return t('shell.shortcuts.labels.focus-mode') }, group: 'Layout', scope: 'workspace', key: 'Mod+Shift+F12' },
  // O for Orchestrator; Mod+Shift+O is the editor's Go to symbol.
  { id: 'orchestrator', get label() { return t('shell.shortcuts.labels.orchestrator') }, group: 'Layout', scope: 'workspace', key: 'Mod+Alt+O' },

  { id: 'find-chat', get label() { return t('shell.shortcuts.labels.find-chat') }, group: 'Tabs', scope: 'workspace', key: 'Mod+F' },
  // Claimed only in front of a chat's message box: an editor keeps its own Mod+Shift+K. Mod+Shift+L is the Asset Browser's.
  { id: 'choose-model', get label() { return t('shell.shortcuts.labels.choose-model') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+M' },
  { id: 'choose-effort', get label() { return t('shell.shortcuts.labels.choose-effort') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+J' },
  { id: 'choose-permissions', get label() { return t('shell.shortcuts.labels.choose-permissions') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+K' },
  { id: 'close-tab', get label() { return t('shell.shortcuts.labels.close-tab') }, group: 'Tabs', scope: 'workspace', key: 'Mod+W' },
  { id: 'new-terminal', get label() { return t('shell.shortcuts.labels.new-terminal') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+T' },
  { id: 'new-browser', get label() { return t('shell.shortcuts.labels.new-browser') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+B' },
  { id: 'save-file', get label() { return t('shell.shortcuts.labels.save-file') }, group: 'Tabs', scope: 'workspace', key: 'Mod+S' },
  // As in VS Code. Claimed only in front of a Markdown file, so Ctrl+Shift+V pastes as plain text everywhere else.
  { id: 'markdown-preview', get label() { return t('shell.shortcuts.labels.markdown-preview') }, group: 'Tabs', scope: 'workspace', key: 'Mod+Shift+V' },
]

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = ['General', 'Layout', 'Tabs']

/** Keys that stay as they are: shown in Settings, but not rebindable. */
export const FIXED_SHORTCUTS: ReadonlyArray<{ label: string; key: string }> = [
  { get label() { return t('shell.shortcuts.switchTab') }, get key() { return `Mod+${t('shell.shortcuts.oneToNine')}` } },
  { get label() { return t('shell.shortcuts.terminalToo') }, key: 'Mod+J' },
]

/** What the operating system or the editors in Mango already use: not offered for rebinding. */
const RESERVED = new Set([
  'Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+Z', 'Mod+Y', 'Mod+Shift+Z',
  'Mod+Q', 'Mod+H', 'Mod+M', 'Mod+Enter', 'Mod+Shift+Enter', 'Mod+J',
])

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)

const SYMBOL_CODES: Record<string, string> = {
  Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: '\'',
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
}

/** The key of an event, independent of Shift (which turns `\` into `|`) and of the layout's letter case. */
function mainKey(e: KeyboardEvent): string | null {
  // With Alt held a Mac types another glyph (or a dead key): read the physical key.
  if (e.altKey) {
    const phys = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code)
    if (phys) return (phys[1] ?? phys[2])!.toLowerCase()
  }
  if (e.key === 'Dead' || e.key === 'Unidentified') return null
  if (e.key.length === 1) {
    if (e.key === ' ') return 'Space'
    // A shifted symbol reports the other glyph: read the physical key instead.
    if (e.shiftKey && !/[a-z0-9]/i.test(e.key)) return SYMBOL_CODES[e.code] ?? null
    return e.key.toLowerCase()
  }
  if (/^(Shift|Control|Alt|Meta|AltGraph|CapsLock)$/.test(e.key)) return null
  return e.key.replace(/^Arrow/, '')
}

/** The binding an event spells, or null when it is only a modifier, or a dead key. */
export function eventCombo(e: KeyboardEvent): string | null {
  const mac = isMac()
  if (!(mac ? e.metaKey : e.ctrlKey)) return null
  // The other of Ctrl and Cmd is a different key on this platform.
  if (mac ? e.ctrlKey : e.metaKey) return null
  const key = mainKey(e)
  if (!key) return null
  const upper = key.length === 1 ? key.toUpperCase() : key
  return ['Mod', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', upper].filter(Boolean).join('+')
}

/** Whether one of the `data-own-keys` around the focus (`"Mod+B Mod+K"`, innermost first) has this key for itself. */
export const ownsKey = (claims: readonly string[], combo: string): boolean => claims.some(c => c.split(/\s+/).includes(combo))

/** Binding parts as the platform names them: `['Ctrl', 'Shift', 'G']`, or `['⌘', '⇧', 'G']` on a Mac. */
export function comboParts(combo: string): string[] {
  const mac = isMac()
  return combo.split(/\+(?!$)/).filter(Boolean).map((p) => {
    if (p === 'Mod') return mac ? '⌘' : 'Ctrl'
    if (p === 'Shift') return mac ? '⇧' : 'Shift'
    if (p === 'Alt') return mac ? '⌥' : 'Alt'
    return p
  })
}

/** A binding written for a tooltip: `Ctrl+Shift+G`, `⌘⇧G` on a Mac. */
export function comboLabel(combo: string): string {
  return comboParts(combo).join(isMac() ? '' : '+')
}

/** Keys of plugins that became part of Mango: the action a rebinding of theirs now belongs to. */
const MOVED_SHORTCUTS = new Map([['plugin:git-log.show', 'git-log']])

/** Plugins' shortcuts are kept under `plugin:<pluginId>.<id>` (see `plugin-host/`). */
export const isPluginShortcut = (id: string) => id.startsWith('plugin:')

/** Why a binding can't be used, or null. `defs`: every action that may own a key (plugins' too). */
export function refuse(combo: string, forId: string, bindings: Record<string, string>, defs: readonly ShortcutDef[] = SHORTCUTS): string | null {
  if (!combo.startsWith('Mod+')) return t('shell.shortcuts.needsMod')
  if (/^Mod\+[1-9]$/.test(combo)) return t('shell.shortcuts.digits')
  if (RESERVED.has(combo)) return t('shell.shortcuts.reserved', { key: comboLabel(combo) })
  const other = defs.find(s => s.id !== forId && bindings[s.id] === combo)
  if (other) return t('shell.shortcuts.taken', { key: comboLabel(combo), label: other.label })
  return null
}

/**
 * The bindings in force: each action's default, unless the user chose another key (or cleared it). A key
 * the user gave to one action is no other's default: a default added later never takes it over.
 * `extra`: plugins' shortcuts; a plugin's default that a built-in key already has is left unbound.
 */
export function resolveBindings(overrides: Record<string, string>, extra: readonly ShortcutDef[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  const chosen = new Set([...SHORTCUTS, ...extra].map(s => overrides[s.id]))
  for (const s of SHORTCUTS) out[s.id] = overrides[s.id] ?? (chosen.has(s.key) ? '' : s.key)
  const taken = new Set(Object.values(out).filter(Boolean))
  for (const s of extra) {
    const own = overrides[s.id]
    const key = own ?? (taken.has(s.key) || RESERVED.has(s.key) || !s.key.startsWith('Mod+') ? '' : s.key)
    out[s.id] = key
    if (key) taken.add(key)
  }
  return out
}

/** Overrides as stored: only known actions, only strings; whatever else an older or newer build wrote is dropped. */
export function cleanOverrides(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const s of SHORTCUTS) {
    const v = (raw as Record<string, unknown>)[s.id]
    if (typeof v === 'string' && v !== s.key) out[s.id] = v
  }
  for (const [old, id] of MOVED_SHORTCUTS) {
    if (id in raw) continue
    const v = (raw as Record<string, unknown>)[old]
    if (typeof v === 'string' && v !== SHORTCUTS.find(s => s.id === id)?.key) out[id] = v
  }
  // A plugin's keys are kept even while it is not loaded (plugins start after the prefs are read).
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isPluginShortcut(id) && !MOVED_SHORTCUTS.has(id) && id.length < 200 && typeof v === 'string') out[id] = v
  }
  return out
}
