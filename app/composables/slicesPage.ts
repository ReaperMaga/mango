import type { Attachment } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import type { Choice, SliceRun } from '~/types/slices'
import { sliceWords } from '~/slices/words'
import type { Button, Do, To } from '~/slices/view'
import { formatLocale } from '~/i18n'
import { toolLabel } from '~/utils/chatTexts'
import { effortName } from '~/utils/effort'
import { call, openExternal } from '~/composables/useBackend'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { useModels } from '~/stores/models'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { orchestratorTabId } from '~/utils/orchestratorTabs'

/** A run's words in the interface language (`slices/words.ts`), and what a choice is called ("Opus 5.6", with its effort "Opus 5.6 · High"). */
export function useSliceWords(where: () => string | null) {
  const { t } = useI18n()
  const models = useModels()
  const name = (c: Choice) => models.label(c.agent, c.model, where())
  /** With the model "Default" runs, where that is known: for what runs next. */
  const real = (c: Choice): Choice => ({ ...c, model: models.real(c.agent, c.model, where()) })
  /** `over`: nothing runs with it any more, and nobody noted what "Default" was then. A CLI's own default that nobody knows has no name that says whose it is. */
  const chosen = (c: Choice, over = false) => {
    const runs = over ? c : real(c)
    return [runs.model === 'default' ? AGENTS[c.agent].name : '', name(runs)].filter(Boolean).join(' · ')
  }
  const full = (c: Choice, over = false) => [chosen(c, over), c.effort && effortName(c.effort)].filter(Boolean).join(' · ')
  return { t, real, chosen, full, ...sliceWords({ t: (key, values = {}, count) => (count === undefined ? t(key, values) : t(key, values, count)), locale: formatLocale, model: name }) }
}

/**
 * How one run is being looked at in this window, and what is being written about it. Kept across tab changes, never saved
 * with the run.
 */
function newPage() {
  return reactive({
    text: '', files: [] as Attachment[],
    /** Whom the box writes to; null: the whole run. */
    to: null as To | null,
    /** The slice clicked last: the box offers to write to it. */
    offer: null as string | null,
    /** Rises when the box should take the keyboard. */
    focus: 0,
    goal: false,
    /** Answers picked and not handed over yet, by question. */
    picked: {} as Record<string, string>,
    /** The person's note whose answer was closed. */
    closed: '',
    error: '',
  })
}
export type SlicePage = ReturnType<typeof newPage>
/** How runs are looked at while they are built: remembered in this window, for every run. */
export const slicesView = reactive({ look: 'list' as 'list' | 'office' })
const pages = new Map<string, SlicePage>()
export function slicePage(id: string): SlicePage {
  let page = pages.get(id)
  if (!page) pages.set(id, page = newPage())
  if (pages.size > 12) pages.delete(pages.keys().next().value!)
  return page
}

/** What a chat's agent did last, as its newest tool row says it. */
export function useLastDone(chat: () => string | undefined) {
  const { t } = useI18n()
  const threads = useThreads()
  return computed(() => {
    const messages = threads.byId(chat() ?? '')?.messages ?? []
    const part = messages.at(-1)?.role === 'agent' ? messages.at(-1)!.parts.findLast(p => p.type === 'tool') : undefined
    if (part?.type !== 'tool') return ''
    return part.description || [part.label ? toolLabel(part.label) : t(`chat.tool.done.${part.tool}`), part.target].filter(Boolean).join(' ').split('\n')[0]!
  })
}

/** What was pressed and is on its way: starting a run's coordinator takes seconds, and pressed again it is still the same. */
const pressed = new Set<string>()

/** What the buttons of the page do (`slices/view.ts` `Do`), with the question that comes before some of them. */
export function useSliceActs(run: () => SliceRun) {
  const slices = useSlices()
  const threads = useThreads()
  const ws = useWorkspace()
  const words = useSliceWords(() => run().projectPath)
  const page = computed(() => slicePage(run().id))

  /** Runs something the store does, and says when it did not work. */
  async function tryTo(work: () => Promise<unknown>): Promise<boolean> {
    page.value.error = ''
    try {
      if (await work() !== false) return true
      page.value.error = words.t('slices.goneBy')
    } catch (e) {
      page.value.error = e instanceof Error ? e.message : String(e)
    }
    return false
  }

  function writeTo(to: To | null) {
    page.value.to = to
    page.value.offer = null
    page.value.focus++
  }

  function go(what: Do) {
    switch (what.do) {
      case 'act': {
        const { id } = run()
        const key = `${id} ${JSON.stringify(what.action)}`
        const act = () => {
          if (pressed.has(key)) return
          pressed.add(key)
          void tryTo(() => slices.act(id, what.action)).finally(() => pressed.delete(key))
        }
        if (what.ask) ws.confirm = { ...words.ask(what.ask), run: act }
        else act()
        break
      }
      case 'write': writeTo(what.to); break
      case 'chat': {
        const id = run().chats[what.who]
        if (id && threads.byId(id)) threads.show(id)
        break
      }
      case 'resume': void tryTo(() => slices.resume(run().id)); break
      case 'changes': ws.openTool('changes'); break
      case 'signin': ws.openSettings('agents', what.agent); break
    }
  }

  /**
   * Opens the pull request of a run on a branch of its own. That branch has to be the one checked out: with another one
   * there, the person is asked first.
   */
  async function pull() {
    const { id, projectPath: path, target } = run()
    const branch = target?.branch ?? ''
    const make = async () => {
      const url = await slices.pullRequest(id)
      if (/^https:\/\//i.test(url)) await openExternal(url)
    }
    let other = false
    await tryTo(async () => {
      await slices.look(path)
      const at = slices.looks[path]
      other = !!branch && !!at && !at.error && !at.problem && at.branch !== branch
      if (!other) await make()
    })
    if (!other) return
    ws.confirm = {
      title: words.t('slices.ask.switchTitle', { branch }), body: words.t('slices.ask.switch', { branch }), label: words.t('slices.ask.switchDo'),
      run: () => void tryTo(async () => {
        try { await useFiles().aroundChange([path], () => call('git_checkout', { path, branch, create: false })) } finally { void useGit().refresh(path) }
        await make()
      }),
    }
  }

  /** Its details beside the page, and the box offers to write to it. */
  function open(what: { slice?: string; check?: string }) {
    slices.select(run().id, what)
    ws.openTool('run')
    const s = run().slices.find(x => x.id === what.slice)
    page.value.offer = s && s.state !== 'merged' && s.state !== 'dropped' ? s.id : null
  }

  /** Where the page says what it needs. */
  function showNeeds() {
    slicesView.look = 'list'
    threads.show(orchestratorTabId(run().projectPath))
  }

  const items = (buttons: Button[]) => buttons.map(b => ({ label: words.button(b), danger: b.label === 'drop' || b.label === 'undo', onSelect: () => go(b.does) }))
  return { go, open, showNeeds, writeTo, tryTo, pull, items, page }
}
