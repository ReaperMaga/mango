import type { AgentMcpServer } from './types.ts'

/**
 * The screenshot tool of a remote environment with a desktop (`mango-screen`): an MCP server the CLI starts
 * itself, inside the environment, so every agent gets it the same way and it needs no way back to this
 * computer. Added to a run by whoever starts it: the desktop (`agents/index.ts`), the phone
 * (`mobile/src/agents/run.ts`) and the coordinator (`coordinator/coordinator.ts`).
 *
 * Runs in plain Node with type stripping: type-only imports, erasable syntax.
 */

/** The server's name (names starting with `mango-` are Mango's own, see `mcpNameProblem`). */
export const SCREEN_SERVER = 'mango-screen'

/**
 * What starts it: a launcher the Desktop and GPU desktop components install (`SCREENSHOT` in
 * crates/mango-envs/src/recipes.rs). An environment with this file has the tool. One set up by an older Mango
 * has no launcher but a Claude Code plugin with the same tool, so no agent ever sees two.
 */
export const SCREEN_LAUNCHER = '/usr/local/bin/mango-screen-mcp'

/** Asked again after this long: a desktop may have been installed, or the environment replaced. */
const ASK_AGAIN_MS = 5 * 60_000

export function screenServer(): AgentMcpServer {
  return { name: SCREEN_SERVER, transport: 'stdio', command: SCREEN_LAUNCHER, args: [], env: {}, readOnlyTools: ['screenshot'] }
}

/**
 * Finds the tool for a run in the environment `key` (a host and an instance), asking `has` at most once in a
 * while: a round trip per message is too many. When it can't be told, the run goes on without the tool and the
 * next one asks again.
 */
export function screenFinder(now: () => number = Date.now) {
  const known = new Map<string, { at: number; has: Promise<boolean> }>()
  return async (key: string, has: () => Promise<boolean>): Promise<AgentMcpServer | undefined> => {
    let entry = known.get(key)
    if (!entry || now() - entry.at > ASK_AGAIN_MS) {
      entry = { at: now(), has: (async () => has())() }
      known.set(key, entry)
    }
    try {
      return await entry.has ? screenServer() : undefined
    } catch {
      if (known.get(key) === entry) known.delete(key)
      return undefined
    }
  }
}
