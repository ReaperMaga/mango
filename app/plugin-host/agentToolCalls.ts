import { watch } from 'vue'
import { cliOf } from '~/types/chat'
import type { AgentMcpServer } from '~/agents/types'
import type { PluginToolCall } from '~/types/ipc'
import { call, isTauri, on } from '~/composables/useBackend'
import { isBusy, useThreads } from '~/stores/threads'
import { runTool, serverOf } from './agentTools'
import { reg, report } from './registry'
import type { AgentRunContext } from './types'

/**
 * The window's side of plugins' tools for agents (`mango.agents.registerTools`, `src-tauri/src/plugin_tools.rs`): each run gets a
 * server per plugin that has some for it, and a call arrives as `plugin-tools://call` in every window; the one holding the chat runs it.
 */

const AVAILABLE_MS = 3000
/** A sign of life, so the backend knows this window is still at it. */
const BEAT_MS = 25_000

let listening: Promise<void> | null = null

/** The servers for a run. One that cannot be had is left out: the run goes on without. */
export async function pluginToolsFor(run: AgentRunContext): Promise<AgentMcpServer[]> {
  if (!isTauri() || !reg.agentTools.length) return []
  const found = await Promise.all(reg.agentTools.map(async (server): Promise<AgentMcpServer | null> => {
    try {
      if (server.available && !(await inTime(server.available({ ...run })))) return null
      const mcp = await call('plugin_tools_mcp', { threadId: run.threadId, client: cliOf(run.agent), projectPath: run.projectPath, server: serverOf(server) })
      return { name: mcp.name, transport: 'http', url: mcp.url, headers: {}, timeoutSec: mcp.timeoutSec, readOnlyTools: mcp.readOnlyTools, asks: true }
    } catch (e) {
      report(server.pluginId, e, `Tools for agents "${server.name}"`)
      return null
    }
  }))
  const servers = found.filter(s => s !== null)
  if (servers.length) await (listening ??= on('plugin-tools://call', (req) => { void take(req) }).then(() => {}))
  return servers
}

async function inTime(answer: boolean | Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error(`available() took longer than ${AVAILABLE_MS} ms.`)), AVAILABLE_MS) })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** One call, when this window holds the chat. */
async function take({ callId, threadId, server: name, tool: toolName, args, waitMs }: PluginToolCall) {
  const threads = useThreads()
  const thread = threads.byId(threadId)
  // Another window holds the chat: that one answers.
  if (!thread) return
  const from = Date.now()
  // Rejects when another window was faster, or nobody waits any more.
  if (!(await call('plugin_tool_answer', { callId, state: 'started' }).then(() => true, () => false))) return

  const stop = new AbortController()
  const server = reg.agentTools.find(s => s.name === name)
  const tool = server?.tools.find(t => t.name === toolName)
  const off = () => stop.abort('The plugin these tools belong to was turned off or updated in Mango.')
  const unwatch = watch(() => { const t = threads.byId(threadId); return !!t && isBusy(t) }, (busy) => { if (!busy) stop.abort('The turn was stopped.') }, { immediate: true, flush: 'sync' })
  const beat = setInterval(() => {
    call('plugin_tool_answer', { callId, state: 'working' }).catch(() => stop.abort('Nobody waits for this call any more.'))
  }, BEAT_MS)
  if (!server || !tool || server.gone.signal.aborted) off()
  server?.gone.signal.addEventListener('abort', off)
  try {
    const outcome = !server || !tool
      ? { error: String(stop.signal.reason) }
      : await runTool({
          tool,
          args,
          // The agent may have moved into a worktree since its turn began.
          run: { threadId, agent: thread.agent, projectPath: (threads.rootOf(threadId) ?? thread).projectPath, workdir: threads.workdirFor(threadId) ?? thread.projectPath },
          waitMs: waitMs - (Date.now() - from),
          stop: stop.signal,
          onError: e => report(server.pluginId, e, `Tool "${toolName}"`),
        })
    await call('plugin_tool_answer', { callId, ...('error' in outcome ? { state: 'error' as const, error: outcome.error } : { state: 'done' as const, content: outcome.content }) })
  } catch {
    // The call is over on the backend's side.
  } finally {
    clearInterval(beat)
    unwatch()
    server?.gone.signal.removeEventListener('abort', off)
  }
}
