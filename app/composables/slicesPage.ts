import type { Attachment } from '~/types/chat'
import { AGENTS } from '~/types/chat'
import type { Choice, SliceRun } from '~/types/slices'
import { answersOf, questionsOf, type Meant } from '~/slices/questions'
import { mendable } from '~/slices/record'
import { sliceWords } from '~/slices/words'
import { landedOn, stageOf, type Button, type Do } from '~/slices/view'
import { formatLocale } from '~/i18n'
import { effortName } from '~/utils/effort'
import { addReviewRule } from '~/composables/reviewRules'
import { call, openExternal } from '~/composables/useBackend'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { useGitLog } from '~/stores/gitLog'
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
    /** Whom that is for, while there is something in it. */
    meant: null as Meant | null,
    /** The question the person went to (`Question.key`); null: the first one. */
    at: null as string | null,
    /** Answers picked and not handed over yet, by question of the planner. */
    picked: {} as Record<string, string>,
    /** The check they are saying something is wrong with. */
    wrong: null as string | null,
    /** The box should take the keyboard as soon as it is there. */
    focus: false,
    /** The plan is being changed by hand, in the list's place. */
    byHand: false,
    /** In a narrow map the details take the place of the graph only on request. */
    inspect: false,
    /** The person's note whose answer was closed. */
    closed: '',
    error: '',
  })
}
export type SlicePage = ReturnType<typeof newPage>
/** How runs are looked at while they are built: remembered in this window, for every run. */
export const slicesView = reactive({ look: 'map' as 'map' | 'list' | 'office' })
/** Planning stays in the editable list. There are no desks to visit once a run is over. */
export function showsSliceMap(run: SliceRun): boolean {
  const stage = stageOf(run)
  if (!run.slices.length || slicesView.look === 'list') return false
  return stage === 'done' || (stage === 'build' && (slicesView.look === 'map' || !!run.archived))
}
const pages = new Map<string, SlicePage>()
export function slicePage(id: string): SlicePage {
  let page = pages.get(id)
  if (!page) pages.set(id, page = newPage())
  if (pages.size > 12) pages.delete(pages.keys().next().value!)
  return page
}

const CHECK = 'check:'

/**
 * The page in front, with what needs the person in its box: what `slice` asks, else the first of all. An open slice that is
 * at work would hide what the others ask, so it is not open any more.
 */
export function showSliceNeeds(run: SliceRun, slice?: string): void {
  const slices = useSlices()
  const page = slicePage(run.id)
  page.wrong = null
  const all = questionsOf(run, { asking: sliceAsking(run), picked: page.picked })
  if (showsSliceMap(run)) {
    const target = slice ?? all[0]?.slice
    slices.select(run.id, target ? { slice: target } : null)
    page.inspect = false
  } else if (slices.selected[run.id]?.slice !== slice) slices.select(run.id, null)
  // Over words that are written already it is only shown when somebody goes there.
  page.at = ((slice && all.find(q => q.slice === slice)) || (page.meant ? all[0] : undefined))?.key ?? null
  page.focus = true
  useThreads().show(orchestratorTabId(run.projectPath))
}

/** What was pressed and is on its way: starting a run's coordinator takes seconds, and pressed again it is still the same. */
const pressed = new Set<string>()

/** What the buttons of the page and of its tool window do (`slices/view.ts` `Do`), and what is open there. */
export function useSliceActs(run: () => SliceRun) {
  const slices = useSlices()
  const threads = useThreads()
  const ws = useWorkspace()
  const words = useSliceWords(() => run().projectPath)
  const page = computed(() => slicePage(run().id))

  /* ---------- what is open beside the page ---------- */

  /** The Run tab is in front, and about this run. */
  const beside = computed(() => ws.toolPanel === 'run' && !ws.focusMode && ws.activeProjectPath === run().projectPath)
  // The map hosts the same inspector as the Run window. Never open a second copy.
  const embedded = computed(() => showsSliceMap(run()) && !beside.value)
  /** What was chosen, while that is still in the run. */
  const chosen = computed(() => {
    const at = beside.value || embedded.value ? slices.selected[run().id] : undefined
    return { slice: run().slices.find(s => s.id === at?.slice)?.id, check: run().checks.find(c => c.id === at?.check)?.id, events: at?.events }
  })
  /** The slice that is open, also behind one of its checks. */
  const openSlice = computed(() => chosen.value.slice ?? null)
  /** Colons distinguish the panels from valid slice ids such as "events" and "run". */
  const step = computed(() => (chosen.value.check ? CHECK + chosen.value.check : chosen.value.slice ?? (chosen.value.events ? ':events' : ':run')))
  /** A check opens on top of the selected slice, keeping its builder as the recipient. */
  function open(to: string) {
    slices.select(run().id, to.startsWith(CHECK) ? { ...(openSlice.value ? { slice: openSlice.value } : {}), check: to.slice(CHECK.length) }
      : to === ':events' ? { events: true } : to === ':run' ? null : { slice: to })
    if (embedded.value) page.value.inspect = true
    else ws.openTool('run')
    page.value.at = null
    page.value.error = ''
  }
  function close() {
    slices.select(run().id, null)
    page.value.inspect = false
    if (beside.value) ws.closeTool()
  }

  /* ---------- what is done ---------- */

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
  /** The same thing is done once at a time, wherever it was pressed. */
  async function once(what: string, work: () => Promise<unknown>): Promise<boolean> {
    const key = `${run().id} ${what}`
    if (pressed.has(key)) return false
    pressed.add(key)
    try { return await tryTo(work) } finally { pressed.delete(key) }
  }

  const showPage = () => threads.show(orchestratorTabId(run().projectPath))
  function write() {
    page.value.at = null
    page.value.focus = true
    showPage()
  }

  /** False: it did not work, or the person is asked first. */
  async function go(what: Do): Promise<boolean> {
    const { id, projectPath } = run()
    switch (what.do) {
      case 'act': {
        const act = () => once(JSON.stringify(what.action), () => slices.act(id, what.action))
        if (!what.ask) return await act()
        ws.confirm = { ...words.ask(what.ask), run: () => { void act() } }
        return false
      }
      case 'write':
        if ('wrong' in what.to) page.value.wrong = what.to.wrong
        else open(what.to.slice)
        write()
        return true
      case 'open': open(what.whole ? ':run' : what.step); return true
      case 'chat': {
        const chat = run().chats[what.who]
        if (!chat || !threads.byId(chat)) return false
        threads.show(chat)
        return true
      }
      case 'answers': return await once('answers', async () => {
        if (!await slices.act(id, { kind: 'answer', answers: answersOf(run(), page.value.picked) })) return false
        page.value.picked = {}
      })
      case 'mend': return await once('mend', () => slices.act(id, { kind: 'mend', title: words.mendTitle(mendable(run())) }))
      case 'rule': {
        const hint = run().hints?.find(h => h.id === what.hint)
        return !!hint && await keepRule(hint.id, hint.text)
      }
      case 'edit':
        page.value.byHand = true
        showPage()
        return true
      case 'commits': {
        const newest = landedOn(run())?.newest
        if (newest) useGitLog().show(projectPath, newest)
        return !!newest
      }
      case 'forget': page.value.wrong = null; return true
      case 'resume': return await once('resume', () => slices.resume(id))
      case 'pull': return await once('pull', pull)
      case 'new': return await once('new', () => slices.next(projectPath))
      case 'changes': ws.openTool('changes'); return true
      case 'signin': ws.openSettings('agents', what.agent); return true
    }
  }

  /** The rule stands in the project's file before the run is told: after a file that could not be written it is asked again. */
  const keepRule = (hint: string, text: string): Promise<boolean> => once(`rule ${hint}`, async () => {
    await addReviewRule(run().projectPath, text)
    return await slices.act(run().id, { kind: 'hint', id: hint, ok: true })
  })

  /**
   * Opens the pull request of a run on a branch of its own. That branch has to be the one checked out: with another one
   * there, the person is asked first.
   */
  async function pull(): Promise<void> {
    const { id, projectPath: path, target } = run()
    const branch = target?.branch ?? ''
    const make = async () => {
      const url = await slices.pullRequest(id)
      if (/^https:\/\//i.test(url)) await openExternal(url)
    }
    await slices.look(path)
    const at = slices.looks[path]
    if (!branch || !at || at.error || at.problem || at.branch === branch) return await make()
    ws.confirm = {
      title: words.t('slices.ask.switchTitle', { branch }), body: words.t('slices.ask.switch', { branch }), label: words.t('slices.ask.switchDo'),
      run: () => void once('pull', async () => {
        try { await useFiles().aroundChange([path], () => call('git_checkout', { path, branch, create: false })) } finally { void useGit().refresh(path) }
        await make()
      }),
    }
  }

  const showNeeds = (slice?: string) => showSliceNeeds(run(), slice)
  const items = (buttons: Button[]) => buttons.map(b => ({ label: words.button(b), danger: b.label === 'drop' || b.label === 'undo', onSelect: () => { void go(b.does) } }))
  return { page, step, openSlice, embedded, open, close, go, keepRule, showNeeds, tryTo, items }
}
