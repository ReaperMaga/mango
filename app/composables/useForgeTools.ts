import { useWorkspace, isForgeTool, type ForgeTool } from '~/stores/workspace'
import { useForge } from '~/stores/forge'
import { useThreads } from '~/stores/threads'
import { useReleases } from '~/stores/releases'
import { useActions } from '~/stores/actions'
import { useGit } from '~/stores/git'
import { forgeName } from '~/utils/forge'
import { actionsMark } from '~/utils/actionRuns'
import { vcsTerms } from '~/utils/vcs'

export type ForgeMark = 'running' | 'failed'
export interface ForgeTab {
  id: ForgeTool
  label: string
  /** Its shortcut, as the keyboard shows it ('' when none is set). */
  keys: string
  /** Items linked to the chat in front (Pull requests only). */
  count: number
  /** A release building or failed, a workflow running or failed on this branch. */
  mark: ForgeMark | null
  /** The words for the mark, for labels and tooltips. */
  markWords: string | null
}

/**
 * The forge window: Pull requests, Releases and Actions as the tabs of one tool window, named after
 * the project's forge. What it offers and how each tab is marked, for the tool stripe's one button and
 * the window's header. Reads stores only: the polling stays with useReleaseWatch and useActionsWatch,
 * which the tool stripe runs.
 */
export function useForgeTools() {
  const { t } = useI18n()
  const ws = useWorkspace()
  const forge = useForge()
  const threads = useThreads()
  const releases = useReleases()
  const actions = useActions()
  const git = useGit()

  const terms = computed(() => vcsTerms(ws.activeProject?.vcs))
  /** The git project in view, whatever its remotes say. */
  const project = computed(() => (ws.activeProjectPath && terms.value.forge ? ws.activeProjectPath : null))
  /** The project, only while its remotes name a GitHub or GitLab repository (as the watches have it). */
  const path = computed(() => (forge.connected(project.value) ? project.value : null))
  const provider = computed(() => forge.providerOf(ws.activeProjectPath))
  const gitlab = computed(() => provider.value === 'gitlab')

  /** "GitHub" or "GitLab"; a plain word while the repository is on neither (or not read yet). */
  const title = computed(() => (path.value ? forgeName(provider.value) : t('shell.tools.forge')))

  /** Pull requests and issues linked to the chat in the active pane (or the chat a sub-agent belongs to). */
  const linkCount = computed(() => {
    const id = threads.activePane.threadId
    return (id && threads.byId(id) ? threads.rootOf(id)?.links?.length : 0) ?? 0
  })

  const releaseMark = computed<ForgeMark | null>(() => releases.mark(path.value))
  const actionMark = computed<ForgeMark | null>(() => {
    const p = path.value
    if (!p) return null
    const branch = git.status(threads.workdir ?? ws.activeProjectPath)?.branch ?? null
    const shown = actions.scope === 'branch' ? branch : null
    const runs = (actions.scope === 'branch' && !branch ? undefined : actions.list(p, shown)?.data?.runs) ?? releases.lists[p]?.data?.runs
    return runs ? actionsMark(runs, branch) : null
  })

  const tabs = computed<ForgeTab[]>(() => {
    const open = ws.toolPanel
    const out: ForgeTab[] = []
    // Pull requests and issues live on GitHub or GitLab, which a Lore project has none of. A Unity VCS workspace shows its code reviews there.
    if (terms.value.forge || open === 'links') {
      const plastic = ws.activeProject?.vcs === 'plastic'
      out.push({
        id: 'links',
        label: plastic ? t('links.reviews.title') : gitlab.value ? t('shell.tools.mergeRequests') : t('shell.tools.links'),
        keys: ws.keyLabel('links'),
        count: linkCount.value,
        mark: null,
        markWords: null,
      })
    }
    if (path.value || open === 'releases') {
      const mark = releaseMark.value
      out.push({
        id: 'releases',
        label: t('shell.tools.releases'),
        keys: ws.keyLabel('releases'),
        count: 0,
        mark,
        markWords: mark ? t(mark === 'running' ? 'shell.tools.releaseRunning' : 'shell.tools.releaseFailed') : null,
      })
    }
    if (path.value || open === 'actions') {
      const mark = actionMark.value
      out.push({
        id: 'actions',
        label: gitlab.value ? t('shell.tools.pipelines') : t('shell.tools.actions'),
        keys: ws.keyLabel('actions'),
        count: 0,
        mark,
        markWords: mark ? t(mark === 'running' ? 'shell.tools.actionsRunning' : 'shell.tools.actionsFailed') : null,
      })
    }
    return out
  })

  /** The group's own mark on the stripe: a failure anywhere wins over something running. */
  const mark = computed<ForgeMark | null>(() => {
    const marks = tabs.value.map(x => x.mark)
    return marks.includes('failed') ? 'failed' : marks.includes('running') ? 'running' : null
  })

  const active = computed(() => isForgeTool(ws.toolPanel))

  /** Open the window at the tab used last (or the first offered); close it when it shows. */
  function toggle() {
    if (isForgeTool(ws.toolPanel)) { ws.toggleTool(ws.toolPanel); return }
    const offered = tabs.value.map(x => x.id)
    const id = offered.includes(ws.lastForgeTool) ? ws.lastForgeTool : offered[0]
    if (id) ws.toggleTool(id)
  }

  return { title, provider, connected: computed(() => !!path.value), tabs, mark, active, linkCount, toggle }
}
