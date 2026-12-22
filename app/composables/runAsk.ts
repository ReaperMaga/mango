import type { Component } from 'vue'
import { Database } from 'lucide-vue-next'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import type { Attachment } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { formatTokens } from '~/agents/context'
import { cleanExcerpt } from '~/utils/orchestrationSource'
import { answerOutcome } from '~/utils/runInbox'
import { runState } from '~/utils/orchestratorView'
import { criterionState } from '~/utils/criterionEvidence'
import { taskState } from '~/utils/runTasks'
import { matchCaptures, OPENCODE_ASK, questionScope } from '~/utils/runWorkspace'
import { runView, type PrivateReply, type RunData } from '~/composables/runWorkspace'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'
import { useModels } from '~/stores/models'

/**
 * Ask Mango: a private question about the run. It never reaches the team. Without a model the saved record answers on
 * this computer; with one, a call of its own without tools (`orch.askMango`).
 */
export function useRunAsk(source: () => RunData) {
  const { t, personaName, phaseName, modelText, stateText } = useOrchestratorWords()
  const orch = useOrchestrator()
  const catalog = useModels()
  const ui = runView(source().run)
  /** The agents' marks as menu icons (`MenuItem.icon` takes a component without props). */
  const ClaudeMark: Component = () => h(AgentIcon, { agent: 'claude' })
  const OpenCodeMark: Component = () => h(AgentIcon, { agent: 'opencode' })
  // Questions run on this computer, so it is this computer's OpenCode that lists the models.
  watch(() => ui.to === 'mango', on => { if (on) void catalog.refreshHere('opencode') }, { immediate: true })

  const choices = computed(() => [
    { value: '', label: t('runUI.local'), hint: t('runUI.localOption'), icon: Database as Component, group: undefined as string | undefined },
    ...AGENTS.claude.models.filter(m => m.id !== 'fable').map((m, i) => ({
      value: m.id, label: modelText('claude', m.id, null), hint: undefined, icon: ClaudeMark, group: i ? undefined : t('runUI.modelOption'),
    })),
    // Only once OpenCode has answered here: without it the list would offer a CLI that is not installed.
    ...(catalog.lists.local?.opencode?.length ? catalog.list('opencode', null) : []).map((m, i) => ({
      value: OPENCODE_ASK + m.id, label: modelText('opencode', m.id, null), hint: undefined, icon: OpenCodeMark, group: i ? undefined : t('runUI.opencodeOption'),
    })),
  ])
  const modelItems = computed<MenuItem[]>(() => choices.value.map(c => ({
    label: c.label, hint: c.hint, icon: c.icon, group: c.group, check: 'radio', checked: c.value === ui.model, onSelect: () => { ui.model = c.value },
  })))
  const modelLabel = computed(() => choices.value.find(c => c.value === ui.model)?.label ?? t('runUI.local'))
  /** Who answered, for a reply already given. */
  const answeredBy = (r: PrivateReply) => (r.model ? choices.value.find(c => c.value === r.model)?.label ?? r.model : t('runUI.local'))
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
    const blocked = /blocked|blockiert|заблокир/iu.test(text)
    const { ids, missing } = matchCaptures(shots.filter(s => id !== null && (!id || s.phase === id) && (!task || s.task === task.id)), text)
    const model = ui.model
    const reply: PrivateReply = {
      question: text, files: [...files], model, phase: p?.id, task: task?.id,
      revision: run.revision ?? run.updatedAt, updatedAt: run.updatedAt, text: '', ids, screens,
    }
    ui.askError = ''
    if (files.length && !model) { ui.askError = t('runUI.noModelFiles'); return false }
    ui.asking = true
    try {
      if (id === null) reply.text = t('runUI.noAnswer')
      else if (model) {
        const previous = ui.transcript.filter(r => r.model === model).slice(-4).map(r => ({ question: r.question, text: r.text }))
        const result = await orch.askMango(run.id, text, files, id, model, previous)
        reply.text = result.text
        reply.usage = result.usage
      } else if (screens) reply.text = ids.length ? t('runUI.screens') : t('runUI.none')
      else if (blocked) {
        reply.text = (run.decisions ?? []).filter(d => d.status === 'pending' && (!id || !d.phase || d.phase === id)).map(d => d.question).join('\n') ||
          (run.outcome?.kind === 'incomplete' ? '' : run.note || t('runUI.emptyInbox'))
      } else {
        const answer = p ? [
          phaseName(p) + ' · ' + t('orchestrator.overview.phaseState.' + p.status),
          task ? task.brief : p.summary || p.goal,
          ...(task ? [task] : p.tasks ?? []).map(row => {
            const owner = run.personas.find(a => a.id === row.persona)
            const state = taskState(run, p, row)
            return [row.title, owner && personaName(owner), t('runUI.' + state.status), state.reason, row.report].filter(Boolean).join(' · ')
          }),
        ].join('\n') : run.summary
        const checks = p?.criteria?.map(c => c.description + ' · ' + t('runUI.' + criterionState(p, c)))
        reply.text = cleanExcerpt([answer, ...(checks ?? [])].filter(Boolean).join('\n'), 3000) || t('runUI.noAnswer')
      }
      if (!model && id !== null && !screens && run.status !== 'running' && run.status !== 'draft') {
        const facts = answerOutcome(run)
        const heading = t('runUI.outcome') + ' · ' + stateText(runState(run, null))
        const details = facts.exceptions.map(item => [item.phase, item.explanation || t('runUI.itemSkipped')].join(' · '))
        reply.text = cleanExcerpt([heading, ...facts.reasons.map(reason => t(`runUI.why_${reason}`)),
          facts.detail, ...details, facts.moreExceptions ? t('runUI.moreItems', { n: facts.moreExceptions }) : '',
          reply.text === t('runUI.noAnswer') ? '' : reply.text].filter(Boolean).join('\n'), 4000)
      }
      if (screens && missing.length) reply.text += '\n' + t('runUI.missingDevice', { names: missing.join(', ') })
      ui.transcript = [...ui.transcript.slice(-29), reply]
      return true
    } catch (e) {
      ui.askError = String(e)
      return false
    } finally { ui.asking = false }
  }
  return { ask, modelItems, modelLabel, answeredBy, usage }
}
