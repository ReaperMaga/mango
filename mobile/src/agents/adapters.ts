import type { AgentId } from '~/types/chat'
import type { AgentAdapter } from '~/agents/types'
import { claudeAdapter } from '~/agents/claude'
import { codexAdapter } from '~/agents/codex'
import { opencodeAdapter } from '~/agents/opencode'

/** The phone runs these CLIs in remote environments. Provider accounts belong to the desktop. */
export const adapters: Partial<Record<AgentId, AgentAdapter>> = {
  claude: claudeAdapter,
  codex: codexAdapter,
  opencode: opencodeAdapter,
}
