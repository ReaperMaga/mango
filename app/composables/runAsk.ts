import type { Component } from 'vue'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import type { Attachment } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { formatTokens } from '~/agents/context'
import { listedModels } from '~/utils/modelGroups'
import { matchCaptures, OPENCODE_ASK, questionScope } from '~/utils/runWorkspace'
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
  /** The agents' marks as menu icons (`MenuItem.icon` takes a component without props). */
  const ClaudeMark: Component = () => h(AgentIcon, { agent: 'claude' })
  const OpenCodeMark: Component = () => h(AgentIcon, { agent: 'opencode' })
  // Questions run on this computer, so it is this computer's OpenCode that lists the models.
  watch(() => ui.to === 'mango', on => { if (on) void catalog.refreshHere('opencode') }, { immediate: true })

  /** `label` is the menu's row, under its provider's heading; `name` is the model said on its own. */
  const choices = computed(() => [
    ...AGENTS.claude.models.filter(m => m.id !== 'fable').map((m, i) => ({
      value: m.id, name: modelText('claude', m.id, null), label: modelText('claude', m.id, null), icon: ClaudeMark, group: i ? undefined : t('runUI.modelOption'), find: AGENTS.claude.name,
    })),
    // Only once OpenCode has answered here: without it the list would offer a CLI that is not installed.
    ...listedModels('opencode', catalog.lists.local?.opencode?.length ? catalog.list('opencode', null) : []).map(({ model: m, name, provider, head }, i) => ({
      value: OPENCODE_ASK + m.id, name: modelText('opencode', m.id, null), label: provider ? name : modelText('opencode', m.id, null), icon: OpenCodeMark,
      group: i ? head : t('runUI.opencodeOption'), find: `${m.id} ${provider ?? AGENTS.opencode.name}`,
    })),
  ])
  /** The one chosen last, else the first CLI that is here. */
  const model = computed(() => ws.askModel ||
    (ws.agents.find(a => a.id === 'claude')?.installed === false && ws.agents.find(a => a.id === 'opencode')?.installed ? OPENCODE_ASK + 'default' : 'sonnet'))
  const nameOf = (id: string) => choices.value.find(c => c.value === id)?.name ?? id.replace(OPENCODE_ASK, '')
  const modelItems = computed<MenuItem[]>(() => choices.value.map(c => ({
    label: c.label, icon: c.icon, group: c.group, find: c.find, check: 'radio', checked: c.value === model.value, onSelect: () => { ws.askModel = c.value; ws.persist() },
  })))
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
  return { ask, model, modelItems, modelLabel, answeredBy, usage }
}
