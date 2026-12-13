import { defineStore } from 'pinia'
import { t } from '~/i18n'
import type { RunForward } from '~/types/ipc'
import type { RunConfig } from '~/types/run'
import { call, on } from '~/composables/useBackend'
import { useWorkspace, type TerminalTab } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { sepOf } from '~/utils/paths'
import { commandsOf, detectRunConfigs, partTitle, portsInOutput, portVars, remember, sameConfig, visibleConfigs } from '~/utils/runConfigs'

/**
 * Run configurations, like an IDE's: what the working copy in view (the active chat's worktree, or the
 * project) offers in the titlebar, and the runs going on.
 *
 * - **Detected** configurations come from that folder's files (`run_manifests`, then `utils/runConfigs.ts`),
 *   its sub-projects included. They are not saved: they follow the files, so a worktree on another branch
 *   is looked at for itself.
 * - **Saved** ones are the user's: made in the dialog, or a detected one changed there (it keeps its id and
 *   then shadows the detected one). Deleting a detected one hides it. Kept per project in localStorage,
 *   shared by the project's worktrees.
 * - A **run** is a terminal tab (`TerminalTab.run`) that runs the command instead of a shell, in the folder
 *   it was chosen in; a configuration with several commands runs each in a tab of its own
 *   (`TerminalRun.part`), started and stopped together.
 * - A command whose own port something else holds when it starts gets the next free one (`run_start`).
 * - In a remote project a run can be **proxied**: its ports inside the environment are forwarded to the
 *   same ports on this computer (`run_forward`), the listed ones at once and, when asked, every port its
 *   output names. A forward lasts while a run that wanted it is running.
 */

const LS_KEY = 'mango.run'
/** A project on this computer is looked at again after this long; a remote one only when asked (a round trip). */
const LOCAL_STALE_MS = 10_000
/** A run asked to stop gets Ctrl+C first, and is ended outright when still running after this long. */
const STOP_GRACE_MS = 2500

interface Stored {
  configs?: Record<string, RunConfig[]>
  selected?: Record<string, string>
  hidden?: Record<string, string[]>
  /** The configurations run last per project, newest first (what the picker shows first). */
  recent?: Record<string, string[]>
}

function readStored(): Stored {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LS_KEY) || '{}')
    return raw && typeof raw === 'object' ? (raw as Stored) : {}
  } catch {
    return {}
  }
}

const cleanPorts = (ports: unknown): number[] =>
  Array.isArray(ports) ? ports.filter((p): p is number => Number.isInteger(p) && p > 0 && p < 65536) : []

/** Older or hand-edited entries: keep the ones that make sense, with every field present. */
function normalize(list: unknown): RunConfig[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((c): RunConfig[] => {
    if (!c || typeof c !== 'object') return []
    const x = c as Partial<RunConfig>
    if (typeof x.id !== 'string' || typeof x.name !== 'string' || typeof x.command !== 'string') return []
    const config: RunConfig = {
      id: x.id,
      name: x.name,
      kind: x.kind ?? 'shell',
      command: x.command,
      dir: typeof x.dir === 'string' ? x.dir : '',
      env: Array.isArray(x.env) ? x.env.filter(e => e && typeof e.name === 'string' && typeof e.value === 'string') : [],
      ports: cleanPorts(x.ports),
      autoPorts: x.autoPorts !== false,
    }
    const also = Array.isArray(x.also)
      ? x.also.flatMap(a => (a && typeof a === 'object' && typeof a.command === 'string'
        ? [{ command: a.command, dir: typeof a.dir === 'string' ? a.dir : '', ports: cleanPorts(a.ports) }]
        : []))
      : []
    if (also.length) config.also = also
    return [config]
  })
}

/** A stored map of id lists, with anything else left out. */
function stringLists(v: unknown): Record<string, string[]> {
  if (!v || typeof v !== 'object') return {}
  const out: Record<string, string[]> = {}
  for (const [k, list] of Object.entries(v)) if (Array.isArray(list)) out[k] = list.filter(x => typeof x === 'string')
  return out
}

/** The folder a command runs in: the working copy in view's, or a sub-folder of it in that path's own style. */
export function runFolder(root: string, dir: string): string {
  const clean = dir.replace(/^\/+|\/+$/g, '')
  if (!clean) return root
  const sep = isEnvPath(root) ? '/' : sepOf(root)
  return root.replace(/[\\/]+$/, '') + sep + (sep === '/' ? clean : clean.replace(/\//g, sep))
}

/** Forwards are per environment and port: two projects in one environment share them. */
function forwardKey(project: string, port: number): string {
  const env = parseEnvPath(project)
  return env ? `${env.hostId}/${env.instance}:${port}` : `${project}:${port}`
}

export interface LiveForward extends RunForward {
  key: string
  /** The run tabs that want it; it closes when none is left. Empty: made by hand, closed by hand. */
  owners: string[]
}

let listening: Promise<void> | null = null

export const useRunConfigs = defineStore('run', {
  state: () => {
    const stored = readStored()
    const configs: Record<string, RunConfig[]> = {}
    for (const [path, list] of Object.entries(stored.configs ?? {})) configs[path] = normalize(list)
    return {
      saved: configs,
      selected: (stored.selected ?? {}) as Record<string, string>,
      hidden: stringLists(stored.hidden),
      recent: stringLists(stored.recent),
      detected: {} as Record<string, RunConfig[]>,
      /** When each project was last looked at, and the looks in flight. */
      detectedAt: {} as Record<string, number>,
      detecting: {} as Record<string, boolean>,
      detectError: {} as Record<string, string | null>,
      forwards: [] as LiveForward[],
      /** The configurations dialog: open on a folder in view, with one configuration chosen. */
      dialog: null as null | { folder: string; select: string | null },
    }
  },

  getters: {
    /**
     * Every configuration of the folder in view: the project's saved ones (in their order), then the ones
     * detected in that folder, not shadowed or hidden.
     */
    configsFor: s => (path: string | null | undefined): RunConfig[] => {
      if (!path) return []
      const project = useThreads().ownerOf(path)
      return visibleConfigs(s.saved[project] ?? [], s.detected[path] ?? [], s.hidden[project] ?? [])
    },
    /** The detected configurations hidden in the folder's project. */
    hiddenFor: s => (path: string | null | undefined): string[] => {
      if (!path) return []
      return s.hidden[useThreads().ownerOf(path)] ?? []
    },
    /** The configurations the folder's project ran last, newest first. */
    recentFor: s => (path: string | null | undefined): string[] => {
      if (!path) return []
      return s.recent[useThreads().ownerOf(path)] ?? []
    },
    /** The run tabs, live or ended, in the panel's order. */
    runTabs(): TerminalTab[] {
      return useWorkspace().terminalTabs.filter(x => x.run)
    },
  },

  actions: {
    /* ---------- configurations ---------- */

    /** The configuration chosen in the folder's picker: the project's last pick, else the first. */
    selectedFor(path: string | null | undefined): RunConfig | null {
      if (!path) return null
      const list = this.configsFor(path)
      return list.find(c => c.id === this.selected[useThreads().ownerOf(path)]) ?? list[0] ?? null
    },
    select(path: string, id: string) {
      this.selected[useThreads().ownerOf(path)] = id
      this.save()
    },

    /** Look at a project's files for configurations. Without `force` a recent look (any look, for a remote project) is enough. */
    async detect(path: string, force = false) {
      if (this.detecting[path]) return
      const at = this.detectedAt[path]
      if (!force && at && (isEnvPath(path) || Date.now() - at < LOCAL_STALE_MS)) return
      this.detecting[path] = true
      try {
        const manifests = await call('run_manifests', { path })
        // A Windows folder runs through cmd.exe, where wrappers are `gradlew`, not `./gradlew`.
        const windows = !isEnvPath(path) && typeof navigator !== 'undefined' && /Win/.test(navigator.platform)
        this.detected[path] = detectRunConfigs(manifests, { windows })
        this.detectError[path] = null
      } catch (e) {
        this.detectError[path] = e instanceof Error ? e.message : String(e)
      } finally {
        this.detectedAt[path] = Date.now()
        this.detecting[path] = false
      }
    },

    /**
     * The dialog's result for the folder in view: `list` is every configuration it showed, in order. Changed
     * and new ones are saved for the folder's project; detected ones left as they were stay unsaved; detected
     * ones left out are hidden there.
     */
    applyAll(path: string, list: RunConfig[]) {
      const project = useThreads().ownerOf(path)
      const detected = new Map((this.detected[path] ?? []).map(c => [c.id, c]))
      const keep: RunConfig[] = []
      for (const c of list) {
        const found = detected.get(c.id)
        if (found && sameConfig(found, c)) continue
        keep.push({ ...c, detected: undefined })
      }
      const shown = new Set(list.map(c => c.id))
      const hidden = new Set(this.hidden[project] ?? [])
      for (const id of detected.keys()) {
        if (shown.has(id)) hidden.delete(id)
        else hidden.add(id)
      }
      if (keep.length) this.saved[project] = keep
      else delete this.saved[project]
      if (hidden.size) this.hidden[project] = [...hidden]
      else delete this.hidden[project]
      this.save()
    },

    /** Show the detected configurations a project's dialog removed again. */
    restoreHidden(path: string) {
      delete this.hidden[useThreads().ownerOf(path)]
      this.save()
    },

    openDialog(path: string | null | undefined, select: string | null = null) {
      if (!path) return
      void this.detect(path)
      this.dialog = { folder: path, select: select ?? this.selectedFor(path)?.id ?? null }
    },

    /** Write this window's view of the projects it changed, keeping what other windows wrote for the rest. */
    save() {
      const stored = readStored()
      const merge = <T>(mine: Record<string, T>, theirs: Record<string, T> | undefined) => ({ ...(theirs ?? {}), ...mine })
      const out: Stored = {
        configs: merge(this.saved, stored.configs),
        selected: merge(this.selected, stored.selected),
        hidden: merge(this.hidden, stored.hidden),
        recent: merge(this.recent, stored.recent),
      }
      // A project emptied here must not come back from the stored copy.
      for (const path of Object.keys(stored.configs ?? {})) if (!this.saved[path]) delete out.configs![path]
      for (const path of Object.keys(stored.hidden ?? {})) if (!this.hidden[path]) delete out.hidden![path]
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(out))
      } catch { /* full or unavailable: kept for this session */ }
    },

    /* ---------- runs ---------- */

    /** The live run of a configuration in the folder in view, if one is going on (its first tab that still runs). */
    liveRun(path: string, configId: string): TerminalTab | null {
      return this.liveRuns(path, configId)[0] ?? null
    },
    /** Every tab of a configuration's run in that folder that still runs: one per command. */
    liveRuns(path: string, configId: string): TerminalTab[] {
      return this.runTabs.filter(x => x.run!.folder === path && x.run!.configId === configId && !x.exited)
    },

    /**
     * Run a configuration in the folder in view: each of its commands in a tab of the panel, in that folder
     * (a chat's worktree included). One already running is started again in its own tab, and so is an ended
     * run's tab (like an IDE's rerun). `proxied` forwards its ports here (remote projects). `part` runs only
     * that one of its commands.
     */
    run(path: string, configId: string, proxied = false, part: number | null = null) {
      const config = this.configsFor(path).find(c => c.id === configId)
      if (!config) return
      const project = useThreads().ownerOf(path)
      this.selected[project] = configId
      this.recent[project] = remember(this.recent[project] ?? [], configId)
      this.save()
      void this.listen()
      const ws = useWorkspace()
      const remote = isEnvPath(path)
      const commands = commandsOf(config)
      const mine = this.runTabs.filter(x => x.run!.folder === path && x.run!.configId === configId)
      // A command the configuration no longer has: its run ends.
      if (part === null) for (const tab of mine) if ((tab.run!.part ?? 0) >= commands.length && !tab.exited) this.stop(tab.id)
      let first: string | null = null
      commands.forEach((cmd, i) => {
        if (part !== null && i !== part) return
        const spec = {
          folder: path,
          configId,
          part: i,
          name: partTitle(config, i),
          command: cmd.command,
          env: config.env.map(e => ({ ...e })),
          proxied: proxied && remote,
          ports: [...cmd.ports],
          portVars: portVars(cmd.command, config.env),
          autoPorts: config.autoPorts,
        }
        const tab = mine.find(x => (x.run!.part ?? 0) === i)
        if (tab) {
          // The same tab, with what the configuration says now.
          tab.run = { ...spec, restart: tab.run!.restart + 1 }
          tab.title = spec.name
          tab.cwd = runFolder(path, cmd.dir)
          this.release(tab.id)
          if (tab.inEditor) ws.moveTerminalToPanel(tab.id)
          first ??= tab.id
        } else {
          const id = ws.newRunTerminal(runFolder(path, cmd.dir), { ...spec, restart: 0 })
          first ??= id
        }
      })
      // The panel shows the first command's tab.
      if (first) ws.showTerminals(first)
    },

    /** Stop a run: Ctrl+C, so it can tidy up; ended outright when it is still running a moment later, or asked twice. */
    stop(tabId: string) {
      const tab = useWorkspace().terminalTabs.find(x => x.id === tabId)
      if (!tab?.run || tab.exited || !tab.ptyId) return
      const id = tab.ptyId
      if (tab.run.stopping) {
        call('pty_kill', { id }).catch(() => {})
        return
      }
      tab.run.stopping = true
      call('pty_write', { id, data: '\x03' }).catch(() => {})
      setTimeout(() => {
        if (!tab.exited && tab.ptyId === id) call('pty_kill', { id }).catch(() => {})
      }, STOP_GRACE_MS)
    },

    /** Stop every command of a configuration's run. */
    stopConfig(path: string, configId: string) {
      for (const tab of this.liveRuns(path, configId)) this.stop(tab.id)
    },

    /** Run the tab's configuration again in it (stopping it first when it still runs). */
    rerun(tabId: string) {
      const tab = useWorkspace().terminalTabs.find(x => x.id === tabId)
      if (!tab?.run) return
      const config = this.configsFor(tab.run.folder).find(c => c.id === tab.run!.configId)
      const part = tab.run.part ?? 0
      if (config && part < commandsOf(config).length) this.run(tab.run.folder, tab.run.configId, tab.run.proxied, part)
      else tab.run.restart++
    },

    /* ---------- forwarded ports ---------- */

    /** The forwards of a project's environment. */
    forwardsFor(path: string | null | undefined): LiveForward[] {
      const env = parseEnvPath(path)
      if (!env) return []
      return this.forwards.filter(f => f.key.startsWith(`${env.hostId}/${env.instance}:`))
    },

    /** Forward a port of a project's environment here, for `owner` (a run tab id; null: by hand). */
    async forward(project: string, port: number, owner: string | null): Promise<LiveForward | null> {
      if (!isEnvPath(project)) return null
      const key = forwardKey(project, port)
      const have = this.forwards.find(f => f.key === key)
      if (have) {
        if (owner && !have.owners.includes(owner)) have.owners.push(owner)
        return have
      }
      try {
        const made = await call('run_forward', { project, port })
        // Another call may have made it meanwhile.
        const again = this.forwards.find(f => f.key === key)
        if (again) {
          if (owner && !again.owners.includes(owner)) again.owners.push(owner)
          return again
        }
        const live: LiveForward = { ...made, key, owners: owner ? [owner] : [] }
        this.forwards.push(live)
        return live
      } catch (e) {
        useWorkspace().notice(t('run.forwardFailed', { port }), e instanceof Error ? e.message : String(e))
        return null
      }
    },

    /** Stop forwarding one port, whoever wanted it. */
    async unforward(key: string) {
      const i = this.forwards.findIndex(f => f.key === key)
      if (i === -1) return
      const [f] = this.forwards.splice(i, 1)
      await call('run_unforward', { project: f!.project, port: f!.port }).catch(() => {})
    },

    /** A run ended or starts again: the forwards only it wanted close. */
    release(owner: string) {
      for (const f of [...this.forwards]) {
        if (!f.owners.includes(owner)) continue
        f.owners = f.owners.filter(o => o !== owner)
        if (!f.owners.length) void this.unforward(f.key)
      }
    },

    /** A run tab's process started: forward what a proxied run asks for. */
    started(tabId: string) {
      const tab = useWorkspace().terminalTabs.find(x => x.id === tabId)
      const run = tab?.run
      if (!run) return
      run.stopping = false
      if (run.proxied) for (const port of run.livePorts ?? run.ports) void this.forward(run.folder, port, tabId)
    },

    /**
     * Watch the runs' output and exits once: a proxied run's output that names a port (`localhost:5173`)
     * forwards it, and a run that ended lets go of its forwards.
     */
    listen(): Promise<void> {
      if (listening) return listening
      const partial = new Map<string, string>()
      const tabOf = (ptyId: string) => useWorkspace().terminalTabs.find(x => x.run && x.ptyId === ptyId) ?? null
      listening = Promise.all([
        on('pty://data', (e) => {
          const tab = tabOf(e.id)
          const run = tab?.run
          if (!tab || !run?.proxied || !run.autoPorts) return
          // Whole lines only: a port split across two chunks would read as two wrong ones.
          const text = (partial.get(e.id) ?? '') + e.data
          const cut = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'))
          partial.set(e.id, text.slice(cut + 1).slice(-4096))
          if (cut === -1) return
          for (const port of portsInOutput(text.slice(0, cut + 1))) void this.forward(run.folder, port, tab.id)
        }),
        on('pty://exit', (e) => {
          partial.delete(e.id)
          // The tab may be gone already (closed): let every run that no longer runs go.
          setTimeout(() => this.sweep(), 0)
        }),
      ]).then(() => {})
      return listening
    },

    /** Let go of the forwards of runs that ended or whose tab closed. */
    sweep() {
      const live = new Set(this.runTabs.filter(x => !x.exited).map(x => x.id))
      const owners = new Set(this.forwards.flatMap(f => f.owners))
      for (const o of owners) if (!live.has(o)) this.release(o)
    },
  },
})
