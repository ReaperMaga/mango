import type { InjectionKey } from 'vue'
import type { FeedbackItem, Orchestration } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import type { GraphViewport } from '~/types/runGraph'
import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { awaitsUser, waitingFor } from '~/types/chat'
import { capturesOf, type Capture } from '~/utils/runWorkspace'

export const decisionInbox = ref<string | null>(null)
/** CLI prompts stay in the local chat. An inbox link must never act as a grant. */
export function teamPrompts(run: Orchestration) {
  if (run.archived || useOrchestrator().drivenElsewhere(run.id)) return []
  const threads = useThreads()
  return run.personas.flatMap(person => {
    const id = run.chats[person.id]
    const chat = id && threads.byId(id)
    if (!chat || chat.team?.run !== run.id || chat.status !== 'waiting' || !chat.messages.some(m => m.parts.some(awaitsUser))) return []
    return [{ person, id: chat.id, kind: waitingFor(chat) }]
  })
}
export function showDecisionInbox(run: string | null) { decisionInbox.value = run }
export const decisionTarget = ref<{ run: string; phase?: string; view: 'results' | 'plan' } | null>(null)
export type RunView = 'tasks' | 'results' | 'reviews' | 'changes' | 'plan' | 'overview' | 'artifacts' | 'activity' | 'graph'
export interface Destination { view: RunView; phase?: string; task?: string; path?: string }
export interface RunDraft { text: string; files: Attachment[]; task?: string; recipient?: string; phase?: string }
export interface PrivateReply {
  question: string
  files: Attachment[]
  model: string
  phase?: string
  task?: string
  revision: number
  updatedAt: number
  usage?: number
  text: string
  ids: string[]
  screens: boolean
}

function newScratch() {
  return reactive({
    transcript: [] as PrivateReply[], question: '', files: [] as Attachment[], model: '',
    selected: [] as Capture[], sending: false, error: '', top: 0,
    drafts: [] as FeedbackItem[],
  })
}

/** Keep private work across tab changes within this window. Never mirror it to another driver. */
const scratch = new Map<string, ReturnType<typeof newScratch>>()
export function runScratch(run: Orchestration) {
  const id = JSON.stringify([run.projectPath, run.id])
  const state = scratch.get(id) ?? newScratch()
  scratch.delete(id)
  scratch.set(id, state)
  if (scratch.size > 12) scratch.delete(scratch.keys().next().value!)
  return state
}
// Keep only the camera and local controls across remounts. Never retain a projection or a run.
const cameras = new Map<string, GraphViewport>()
export function provideRunWorkspace(run: () => Orchestration | null, paneId: () => string) {
  const orch = useOrchestrator()
  const ui = reactive({
    graphViewport(o: Orchestration, next?: GraphViewport) {
      const key = JSON.stringify([paneId(), o.projectPath, o.id])
      const viewport = next ?? cameras.get(key)
      if (viewport) {
        cameras.delete(key)
        cameras.set(key, viewport)
        if (cameras.size > 12) cameras.delete(cameras.keys().next().value!)
      }
      return viewport
    },
    canFeedback: computed(() => run()?.format === 2 && orch.canMessage(run()!.id)),
    ask: false, dialog: '' as '' | 'messages' | 'goal' | 'review',
    current: { view: 'tasks' } as Destination,
    history: [] as { location: Destination; top: number; focus?: HTMLElement }[],
    gallery: { kind: '', phase: '' },
    drafts: run() ? runScratch(run()!).drafts : [] as FeedbackItem[],
    reattach: null as FeedbackItem | null,
    editing: null as FeedbackItem | null,
    message: null as RunDraft | null,
    goal: null as RunDraft | null,
    shots: computed(() => run() ? capturesOf(run()!) : []),
    scroll: null as HTMLElement | null,
    go(location: Destination, options?: { stayInPlace?: boolean }) {
      ui.history.push({ location: ui.current, top: ui.scroll?.scrollTop ?? 0, focus: document.activeElement as HTMLElement })
      if (ui.history.length > 32) ui.history.shift()
      ui.current = location
      // The phase tab strip stays mounted. Keep keyboard focus and the scroll position there.
      if (options?.stayInPlace) return
      void nextTick(() => { if (ui.scroll) { ui.scroll.scrollTop = 0; ui.scroll.focus() } })
    },
    back() {
      const prior = ui.history.pop()
      if (!prior) return
      ui.current = prior.location
      void nextTick(() => {
        if (ui.scroll) ui.scroll.scrollTop = prior.top
        if (prior.focus?.isConnected) prior.focus.focus({ preventScroll: true })
        else ui.scroll?.focus({ preventScroll: true })
      })
    },
    feedback(seed: Partial<FeedbackItem>) {
      ui.editing = { id: crypto.randomUUID(), text: '', status: 'open', priority: 'normal', ...seed }
      ui.dialog = 'review'
    },
  })
  watch(() => run()?.id, () => {
    Object.assign(ui, { ask: false, gallery: { kind: '', phase: '' }, dialog: '', current: { view: 'tasks' }, history: [], drafts: run() ? runScratch(run()!).drafts : [], reattach: null, editing: null, message: null, goal: null })
  }, { flush: 'sync' })
  provide(key, ui)
  return ui
}
const key: InjectionKey<ReturnType<typeof provideRunWorkspace>> = Symbol('run workspace')
export function useRunWorkspace() { return inject(key)! }
