import { defineStore } from 'pinia'
import { watch } from 'vue'
import { AGENTS, cliOf, isProvider, type CliAgentId, type Part, type Thread } from '~/types/chat'
import type { AgentCallRequest, AgentCallState } from '~/types/ipc'
import { call, isTauri, on } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useProviders } from '~/stores/providers'
import { useModels } from '~/stores/models'
import { canDelegate, linkedRun, chatRunReport, sliceRunReport } from '~/utils/chatOrchestrator'
import { cleanExcerpt } from '~/utils/orchestrationSource'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { sliceLine } from '~/composables/notify'
import { isBusy, useThreads } from '~/stores/threads'
import { isEnvPath } from '~/utils/envPath'
import { agentList, findAgent, type CallableAgent } from '~/utils/callAgent'

/**
 * Calling other agents from a chat: which agents can be called where, and the window's side of the
 * `mango-agents` MCP server (`src-tauri/src/agents_mcp.rs`). A tool call arrives as `agents://call` in every
 * window; the one holding the chat takes it, runs it through `threads.callAgent`, and reports back with
 * `agent_call_answer` (taken, what the other agent does now at least every 30 s, how it ended).
 */

/** How long a sign-in reading is trusted. */
const AUTH_FRESH_MS = 5 * 60 * 1000
/** What the other agent does now goes to the backend at most this often, and at least every `BEAT_MS` (a heartbeat). */
const ACTIVITY_MS = 2000
const BEAT_MS = 25_000

let listening: Promise<void> | null = null

/** What a called chat is doing now, in a few words for the calling agent (tool rows' own words; not UI text). */
export function activityOf(t: Thread | null): string | null {
  if (!t) return null
  if (t.status === 'waiting') return 'waiting for the user in its chat (an approval or a question)'
  const last = t.messages.at(-1)
  const part = last?.role === 'agent' ? last.parts.at(-1) : undefined
  if (!part) return t.status === 'queued' ? 'starting' : null
  const short = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}…` : s)
  switch (part.type) {
    case 'tool': return short([part.description ?? part.label ?? part.tool, part.target].filter(Boolean).join(': '))
    case 'thinking': return 'thinking'
    case 'text': return 'writing its reply'
    default: return null
  }
}

/** The CLI's own row for this `ask_agent` call in the calling chat: running, not linked yet, the oldest such. */
function askRow(caller: Thread): Extract<Part, { type: 'tool' }> | null {
  for (const m of caller.messages.slice(-4)) {
    for (const p of m.parts) {
      if (p.type !== 'tool' || p.status !== 'running' || p.childId) continue
      const said = `${p.label ?? ''} ${p.target}`
      if (/mango[-_]agents/.test(said) && /ask_agent/.test(said)) return p
    }
  }
  return null
}

export const useAgentCalls = defineStore('agentCalls', {
  state: () => ({
    /** Sign-in by CLI, as last read (`agent_auth_status`); a provider is ready when its key is saved. */
    auth: {} as Partial<Record<CliAgentId, { loggedIn: boolean; at: number }>>,
  }),

  getters: {
    /**
     * The agents a chat in `projectPath` can call: installed (in a remote project, the CLIs there) and not known to
     * be signed out, plus the providers with a key on this computer (never in a remote project). The browser
     * preview simulates every agent.
     */
    callable(): (projectPath: string | null) => CallableAgent[] {
      return (projectPath) => {
        const ws = useWorkspace()
        const remote = isEnvPath(projectPath ?? '')
        return useProviders().offered(projectPath).filter((id) => {
          if (!isTauri() || remote) return true
          const cli = cliOf(id)
          const info = ws.agents.find(a => a.id === cli)
          if (info && !info.installed) return false
          return isProvider(id) || this.auth[cli]?.loggedIn !== false
        }).map(id => ({ id, name: AGENTS[id].name }))
      }
    },
  },

  actions: {
    /** Read the CLIs' sign-in again when it is old (or `force`): what `callable` leaves out. */
    async refresh(force = false) {
      void useProviders().load()
      if (!isTauri()) return
      const ws = useWorkspace()
      await Promise.all(ws.agents.filter(a => a.installed).map(async (a) => {
        const known = this.auth[a.id]
        if (!force && known && Date.now() - known.at < AUTH_FRESH_MS) return
        try {
          const s = await call('agent_auth_status', { agent: a.id })
          this.auth[a.id] = { loggedIn: !!s.loggedIn, at: Date.now() }
        } catch { /* unknown: offered, and the run says what is wrong */ }
      }))
    },

    /** Hear the `mango-agents` tool calls (once per window; started with the first run that gets the server). */
    listen(): Promise<void> {
      if (!isTauri()) return Promise.resolve()
      listening ??= on('agents://call', (req) => { void this._take(req) }).then(() => {})
      return listening
    },

    async _answer(callId: string, state: AgentCallState, more: { text?: string; activity?: string | null; label?: string } = {}) {
      try {
        await call('agent_call_answer', { callId, state, ...more })
      } catch { /* the call is over on the backend's side (it timed out, or was collected) */ }
    },

    /** One tool call, when this window holds the calling chat. */
    async _take(req: AgentCallRequest) {
      const threads = useThreads()
      const caller = threads.byId(req.threadId)
      // Another window holds the chat: that one answers.
      if (!caller) return
      const ws = useWorkspace()
      const fail = (text: string) => this._answer(req.callId, 'error', { text })
      if (req.op === 'orchestrator_create' || req.op === 'orchestrator_status') {
        if (ws.chatOrchestrator === 'off' || !canDelegate(caller) || !isBusy(caller))
          return fail('Mango Orchestrator access is unavailable in this chat.')
        if (req.op === 'orchestrator_status') {
          const slices = linkedRun(caller, useSlices().current(caller.projectPath))
          if (slices) return this._answer(req.callId, 'done', { text: sliceRunReport(slices, sliceLine(slices)) })
          const run = linkedRun(caller, useOrchestrator().current(caller.projectPath))
          return run ? this._answer(req.callId, 'done', { text: chatRunReport(run) }) : fail('No current run linked to this chat.')
        }
        // Tool arguments are never proof of user intent. Only the composer can request automatic start.
        const reply = caller.messages.at(-1)
        if (reply?.role !== 'agent' || reply.orchestratorId) return fail('No active reply available for a draft.')
        try {
          const run = useSlices().fromChat(caller, cleanExcerpt(req.prompt ?? ''))
          reply.orchestratorId = run.id
          threads.persist(caller.id)
          return this._answer(req.callId, 'done', { text: 'Mango created a draft. The user must review and start it in the Orchestrator. Do not execute it yourself.' })
        } catch (e) { return fail(String(e)) }
      }
      if (!ws.agentCalls) return fail('Calling other agents is switched off in Mango (Settings > Agents).')
      if (caller.callOf || caller.parentId) return fail('This chat was itself started by a call: it cannot call other agents.')
      await this.refresh()
      const agents = this.callable(caller.projectPath)
      if (req.op === 'list') {
        const models = useModels()
        return this._answer(req.callId, 'done', {
          text: agentList(agents.map(a => ({ ...a, current: a.id === caller.agent, models: models.list(a.id, caller.projectPath).map(m => ({ id: m.id, label: m.label })) }))),
        })
      }
      const found = findAgent(req.agent ?? '', agents)
      if (!('agent' in found)) {
        const known = agents.map(a => a.id).join(', ') || 'none'
        return fail(found.matches.length
          ? `"${req.agent}" could be ${found.matches.join(' or ')}: give the id. Agents you can ask: ${known}.`
          : `No agent "${req.agent}" can be called here. Agents you can ask: ${known} (see list_agents).`)
      }
      const prompt = (req.prompt ?? '').trim()
      if (!prompt) return fail('Give the prompt.')

      let chatId: string | null = null
      let lastSent = ''
      let sentAt = 0
      const send = (force = false) => {
        const now = useThreads().byId(chatId)
        const activity = activityOf(now)
        if (!force && activity === lastSent && Date.now() - sentAt < BEAT_MS) return
        if (!force && Date.now() - sentAt < ACTIVITY_MS) return
        lastSent = activity ?? ''
        sentAt = Date.now()
        void this._answer(req.callId, 'working', { activity })
      }
      let stopWatch = () => {}
      const beat = setInterval(() => send(true), BEAT_MS)
      try {
        const result = await threads.callAgent(caller.id, {
          agent: found.agent,
          model: req.model,
          prompt,
          title: req.title ?? undefined,
          by: 'agent',
          onChat: (id, label) => {
            chatId = id
            void this._answer(req.callId, 'started', { label })
            // The CLI's own row for this call opens the called chat.
            const now = threads.byId(caller.id)
            const row = now && askRow(now)
            if (row) { row.childId = id; threads.persist(caller.id) }
            stopWatch = watch(() => activityOf(threads.byId(id)), () => send(), { flush: 'post' })
          },
        })
        await this._answer(req.callId, result.status, { text: result.text })
      } finally {
        clearInterval(beat)
        stopWatch()
      }
    },
  },
})

