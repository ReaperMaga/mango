import type { AgentId, Attachment } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import { formatTokens } from '~/agents/context'
import { askTarget, matchCaptures, OPENCODE_ASK, questionScope } from '~/utils/runWorkspace'
import { runView, type PrivateReply, type RunData } from '~/composables/runWorkspace'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'
import { useModels } from '~/stores/models'
import { useWorkspace } from '~/stores/workspace'

/**
 * Ask Mango: a private conversation about the run with a model that knows all of it. It never reaches the team: each
 * question is a call of its own without tools (`orch.askMango`).
 */
export function useRunAsk(source: () => RunData) {
  const { t, modelText } = useOrchestratorWords()
  const orch = useOrchestrator()
  const catalog = useModels()
  const ws = useWorkspace()
  const ui = runView(source().run)
  // Questions run on this computer, so it is this computer's OpenCode that lists the models.
  watch(() => ui.to === 'mango', on => { if (on) void catalog.refreshHere('opencode') }, { immediate: true })

  /** OpenCode only once it has answered here: without it the list would offer a CLI that is not installed. */
  const agents = computed<AgentId[]>(() => (catalog.lists.local?.opencode?.length ? ['claude', 'opencode'] : ['claude']))
  const listOf = (agent: AgentId) => (agent === 'claude' ? AGENTS.claude.models.filter(m => m.id !== 'fable') : catalog.list(agent, null))
  /** The one chosen last, else the first CLI that is here. */
  const model = computed(() => ws.askModel ||
    (ws.agents.find(a => a.id === 'claude')?.installed === false && ws.agents.find(a => a.id === 'opencode')?.installed ? OPENCODE_ASK + 'default' : 'sonnet'))
  const target = computed(() => askTarget(model.value))
  function pick(agent: AgentId, id: string) {
    ws.askModel = agent === 'opencode' ? OPENCODE_ASK + id : id
    ws.persist()
  }
  const nameOf = (id: string) => { const at = askTarget(id); return modelText(at.agent, at.model, null) }
  const modelLabel = computed(() => nameOf(model.value))
  /** Who answered, for a reply already given. */
  const answeredBy = (r: PrivateReply) => nameOf(r.model)
  const usage = computed(() => {
    const n = ui.transcript.reduce((sum, r) => sum + (r.usage ?? 0), 0)
    return n ? t('orchestrator.overview.tokens', { n: formatTokens(n) }) : ''
  })

  async function ask(question: string, files: Attachment[], scope?: string): Promise<boolean> {
    const text = question.trim()
    if (!text || ui.asking) return false
    const { run, shots } = source()
    const last = ui.transcript.at(-1)
    const id = questionScope(run.phases, text, last ? last.phase : scope)
    const p = run.phases.find(x => x.id === id)
    const task = p?.tasks?.find(x => text.toLowerCase().includes(x.title.toLowerCase()))
    const screens = /screenshot|capture|screen\b|bildschirm|скрин|сним[ок]/iu.test(text)
    const captures = shots.filter(s => id !== null && (!id || s.phase === id) && (!task || s.task === task.id))
    const ids = screens ? matchCaptures(captures, text).ids : []
    const reply: PrivateReply = { question: text, files: [...files], model: model.value, phase: p?.id, task: task?.id, text: '', ids, screens }
    ui.askError = ''
    ui.asking = text
    try {
      const previous = ui.transcript.slice(-4).map(r => ({ question: r.question, text: r.text }))
      const shown = shots.filter(s => ids.includes(s.id)).map(s => s.title)
      const result = await orch.askMango(run.id, text, files, id ?? '', reply.model, previous, shown)
      reply.text = result.text
      reply.usage = result.usage
      ui.transcript = [...ui.transcript.slice(-29), reply]
      return true
    } catch (e) {
      ui.askError = String(e)
      return false
    } finally { ui.asking = '' }
  }
  return { ask, model, target, agents, listOf, pick, modelLabel, answeredBy, usage }
}
