import type { PluginToolContent, PluginToolServer } from '~/types/ipc'
import type { AgentRunContext, PluginAgentAnswer, PluginAgentTool, PluginAgentTools } from './types'
import { mcpNameProblem } from '../agents/mcp.ts'

/**
 * Tools a plugin gives agents (`mango.agents.registerTools`): what may be registered, and running one so that it always ends.
 * Plain TypeScript (tests/pluginTools.test.ts); `agentToolCalls.ts` ties it to the backend and the chats.
 */

/** Bytes, as `src-tauri/src/plugin_tools.rs` has them. */
const MAX_WORDS = 2000
const MAX_TOOLS = 32
/** Of base64 a model takes no more than 5 MB. */
const MAX_PICTURE = 3_700_000
const MAX_PICTURES = 11_000_000
/** Before a CLI gives up: time to answer with what there is, and for that to arrive. */
const LAST_WORDS_MS = 10_000
const ARRIVES_MS = 3000

const bytes = (s: string) => new TextEncoder().encode(s).length

/** Why this can't be registered, or null. The backend checks the same, but a plugin hears it at once. */
export function toolsProblem(server: PluginAgentTools): string | null {
  const text = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && bytes(v) <= max
  if (typeof server?.name !== 'string') return '"name" is needed.'
  const name = mcpNameProblem(server.name)
  if (name) return name
  if (server.title !== undefined && !text(server.title, 200)) return '"title" is a text of at most 200 bytes.'
  if (server.instructions !== undefined && !text(server.instructions, MAX_WORDS)) return `"instructions" is a text of at most ${MAX_WORDS} bytes.`
  if (server.available !== undefined && typeof server.available !== 'function') return '"available" must be a function.'
  if (!Array.isArray(server.tools) || !server.tools.length || server.tools.length > MAX_TOOLS) return `"tools" lists 1 to ${MAX_TOOLS} tools.`
  const names = new Set<string>()
  for (const t of server.tools) {
    if (typeof t?.name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(t.name) || names.has(t.name)) return `"${String(t?.name)}" is not a tool's name (letters, digits, "_" and "-", each once).`
    names.add(t.name)
    if (!text(t.description, MAX_WORDS)) return `${t.name}: "description" is a text of at most ${MAX_WORDS} bytes.`
    if (t.input?.type !== 'object') return `${t.name}: "input" is a JSON schema with type "object".`
    if (typeof t.run !== 'function') return `${t.name}: "run" must be a function.`
  }
  return null
}

/** What the backend is told of them. */
export const serverOf = (s: PluginAgentTools): PluginToolServer => ({
  name: s.name,
  title: s.title ?? s.name,
  instructions: s.instructions ?? '',
  tools: s.tools.map(t => ({ name: t.name, description: t.description, input: t.input, readOnly: t.readOnly === true })),
})

export type ToolOutcome = { content: PluginToolContent[] } | { error: string }

export interface ToolRun {
  tool: PluginAgentTool
  args: Record<string, unknown>
  run: AgentRunContext
  /** How long the agent waits. */
  waitMs: number
  /** Ends the call at once; its reason (a text) is what the agent reads. */
  stop: AbortSignal
  onError(e: unknown): void
}

/** Runs one tool to an answer. Never rejects, and is over in time whatever the plugin does. */
export async function runTool({ tool, args, run, waitMs, stop, onError }: ToolRun): Promise<ToolOutcome> {
  const abort = new AbortController()
  const last = Math.min(LAST_WORDS_MS, waitMs / 4)
  let late = false
  const timers: ReturnType<typeof setTimeout>[] = []
  const stopped = () => ({ error: typeof stop.reason === 'string' ? stop.reason : 'The call was stopped.' })
  const tooLong = { error: 'The tool did not finish in the time a call has. Ask it for less at once.' }
  if (stop.aborted) return stopped()
  let onStop = () => {}
  try {
    return await Promise.race([
      new Promise<ToolOutcome>((done) => {
        onStop = () => {
          abort.abort()
          done(stopped())
        }
        stop.addEventListener('abort', onStop)
        timers.push(
          setTimeout(() => { late = true; abort.abort() }, waitMs - last),
          setTimeout(() => done(tooLong), waitMs - Math.min(ARRIVES_MS, last / 3)),
        )
      }),
      (async () => {
        try {
          return { content: await contentOf(await tool.run(args, { ...run, signal: abort.signal, endsAt: Date.now() + waitMs - last })) }
        } catch (e) {
          if (stop.aborted) return stopped()
          if (late && (e as { name?: unknown } | null)?.name === 'AbortError') return tooLong
          onError(e)
          return { error: (e instanceof Error ? e.message : String(e)) || 'The tool failed.' }
        }
      })(),
    ])
  } finally {
    for (const t of timers) clearTimeout(t)
    stop.removeEventListener('abort', onStop)
  }
}

async function contentOf(answer: PluginAgentAnswer): Promise<PluginToolContent[]> {
  const out: PluginToolContent[] = []
  let size = 0
  for (const part of typeof answer === 'string' ? [answer] : Array.isArray(answer) ? answer : []) {
    if (typeof part === 'string') {
      out.push({ type: 'text', text: part })
      continue
    }
    const image = part?.image
    if (!(image instanceof Blob) && typeof image !== 'string') throw new TypeError('A tool answers with text, or a list of texts and { image }.')
    const length = typeof image === 'string' ? image.length * 0.75 : image.size
    size += length
    if (length > MAX_PICTURE || size > MAX_PICTURES) out.push({ type: 'text', text: '(A picture was left out here: it is too large.)' })
    else out.push({ type: 'image', data: typeof image === 'string' ? image : await base64(image) })
  }
  return out.length ? out : [{ type: 'text', text: 'Done. There is nothing to show.' }]
}

async function base64(blob: Blob): Promise<string> {
  const data = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  // A call takes only so many arguments.
  for (let at = 0; at < data.length; at += 0x8000) binary += String.fromCharCode(...data.subarray(at, at + 0x8000))
  return btoa(binary)
}
