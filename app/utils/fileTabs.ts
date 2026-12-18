import { parseCommitDiffTab } from '~/utils/commitDiffTabs'
import { parseDiffTab } from '~/utils/diffTabs'
import { parseMergeTab } from '~/utils/mergeTabs'
import { parseDecompiledTab } from '~/utils/decompiledTabs'
import { parseBrowserTab } from '~/utils/browserTabs'
import { parseTerminalTab } from '~/utils/terminalTabs'
import { parsePanelEditorTab, parsePluginTab } from '~/plugin-host/ids'
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'

/**
 * Project files open in the main pane as tabs next to chats and diffs. The
 * id carries the project and the file's path inside it (forward slashes).
 */
const PREFIX = 'file\u0001'

export const fileTabId = (projectPath: string, file: string) => `${PREFIX}${projectPath}\u0001${file}`

export const isFileTab = (id: string | null | undefined): id is string => !!id && id.startsWith(PREFIX)

export function parseFileTab(id: string | null | undefined) {
  if (!isFileTab(id)) return null
  const [, projectPath = '', file = ''] = id.split('\u0001')
  const cut = file.lastIndexOf('/')
  return { projectPath, file, name: file.slice(cut + 1) || file, dir: cut > 0 ? file.slice(0, cut) : '' }
}

/** The project a diff, merge, file, decompiled source, browser, terminal, plugin or Orchestrator tab belongs to; null for chats (ask the threads store). */
export const tabProject = (id: string | null | undefined) =>
  parseFileTab(id)?.projectPath ?? parseDiffTab(id)?.projectPath ?? parseMergeTab(id)?.projectPath ?? parseCommitDiffTab(id)?.projectPath ?? parseBrowserTab(id)?.projectPath
  ?? parseDecompiledTab(id)?.projectPath ?? parseTerminalTab(id)?.projectPath ?? parsePluginTab(id)?.projectPath ?? parsePanelEditorTab(id)?.projectPath
  ?? parseOrchestratorTab(id)?.projectPath ?? null
