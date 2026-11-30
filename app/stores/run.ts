import { defineStore } from 'pinia'
import { t } from '~/i18n'
import type { RunForward } from '~/types/ipc'
import type { RunConfig } from '~/types/run'
import { call, on } from '~/composables/useBackend'
import { useWorkspace, type TerminalTab } from '~/stores/workspace'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { sepOf } from '~/utils/paths'
import { detectRunConfigs, portsInOutput } from '~/utils/runConfigs'

/**
 * Run configurations, like an IDE's: what a project's picker in the titlebar offers, and the runs going on.
 *
 * - **Detected** configurations come from the project's files (`run_manifests`, then `utils/runConfigs.ts`),
 *   its sub-projects included. They are not saved: they follow the files.
 * - **Saved** ones are the user's: made in the dialog, or a detected one changed there (it keeps its id and
 *   then shadows the detected one). Deleting a detected one hides it. Kept per project in localStorage.
 * - A **run** is a terminal tab (`TerminalTab.run`) that runs the command instead of a shell.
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
}

function readStored(): Stored {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LS_KEY) || '{}')
    return raw && typeof raw === 'object' ? (raw as Stored) : {}
  } catch {
    return {}
  }
}

/** Older or hand-edited entries: keep the ones that make sense, with every field present. */
function normalize(list: unknown): RunConfig[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((c): RunConfig[] => {
    if (!c || typeof c !== 'object') return []
    const x = c as Partial<RunConfig>
    if (typeof x.id !== 'string' || typeof x.name !== 'string' || typeof x.command !== 'string') return []
    return [{
      id: x.id,
      name: x.name,
      kind: x.kind ?? 'shell',
      command: x.command,
      dir: typeof x.dir === 'string' ? x.dir : '',
      env: Array.isArray(x.env) ? x.env.filter(e => e && typeof e.name === 'string' && typeof e.value === 'string') : [],
      ports: Array.isArray(x.ports) ? x.ports.filter(p => Number.isInteger(p) && p > 0 && p < 65536) : [],
      autoPorts: x.autoPorts !== false,
    }]
  })
}

/** The folder a configuration runs in: the project's, or a sub-folder of it in the project path's own style. */
export function runFolder(projectPath: string, dir: string): string {
  const clean = dir.replace(/^\/+|\/+$/g, '')
  if (!clean) return projectPath
  const sep = isEnvPath(projectPath) ? '/' : sepOf(projectPath)
  return projectPath.replace(/[\\/]+$/, '') + sep + (sep === '/' ? clean : clean.replace(/\//g, sep))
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
      hidden: (stored.hidden ?? {}) as Record<string, string[]>,
      detected: {} as Record<string, RunConfig[]>,
      /** When each project was last looked at, and the looks in flight. */
      detectedAt: {} as Record<string, number>,
      detecting: {} as Record<string, boolean>,
      detectError: {} as Record<string, string | null>,
      forwards: [] as LiveForward[],
      /** The configurations dialog: open on a project, with one configuration chosen. */
      dialog: null as null | { projectPath: string; select: string | null },
    }
  },

  getters: {
    /** Every configuration of a project: the saved ones (in their order), then the detected ones not shadowed or hidden. */
    configsFor: s => (path: string | null | undefined): RunConfig[] => {
      if (!path) return []
      const saved = s.saved[path] ?? []
      const hidden = new Set(s.hidden[path] ?? [])
      const ids = new Set(saved.map(c => c.id))
      return [...saved, ...(s.detected[path] ?? []).filter(c => !ids.has(c.id) && !hidden.has(c.id))]
    },
    /** The run tabs, live or ended, in the panel's order. */
    runTabs(): TerminalTab[] {
      return useWorkspace().terminalTabs.filter(x => x.run)
    },
  },

  actions: {
    /* ---------- configurations ---------- */

    /** The configuration chosen in a project's picker: the one picked last, else the first. */
    selectedFor(path: string | null | undefined): RunConfig | null {
      const list = this.configsFor(path)
      if (!path) return null
      return list.find(c => c.id === this.selected[path]) ?? list[0] ?? null
    },
    select(path: string, id: string) {
      this.selected[path] = id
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
     * The dialog's result for a project: `list` is every configuration it showed, in order. Changed and new ones are
     * saved; detected ones left as they were stay unsaved; detected ones left out are hidden.
     */
    applyAll(path: string, list: RunConfig[]) {
      const detected = new Map((this.detected[path] ?? []).map(c => [c.id, c]))
      const same = (a: RunConfig, b: RunConfig) => JSON.stringify({ ...a, detected: undefined }) === JSON.stringify({ ...b, detected: undefined })
      const keep: RunConfig[] = []
      for (const c of list) {
        const found = detected.get(c.id)
        if (found && same(found, c)) continue
        keep.push({ ...c, detected: undefined })
      }
      const shown = new Set(list.map(c => c.id))
      const hidden = new Set(this.hidden[path] ?? [])
      for (const id of detected.keys()) {
        if (shown.has(id)) hidden.delete(id)
        else hidden.add(id)
      }
      if (keep.length) this.saved[path] = keep
      else delete this.saved[path]
      if (hidden.size) this.hidden[path] = [...hidden]
      else delete this.hidden[path]
      this.save()
    },

    /** Show the detected configurations a project's dialog removed again. */
    restoreHidden(path: string) {
      delete this.hidden[path]
      this.save()
    },

    openDialog(path: string | null | undefined, select: string | null = null) {
      if (!path) return
      void this.detect(path)
      this.dialog = { projectPath: path, select: select ?? this.selectedFor(path)?.id ?? null }
    },

    /** Write this window's view of the projects it changed, keeping what other windows wrote for the rest. */
    save() {
      const stored = readStored()
      const merge = <T>(mine: Record<string, T>, theirs: Record<string, T> | undefined) => ({ ...(theirs ?? {}), ...mine })
      const out: Stored = {
        configs: merge(this.saved, stored.configs),
        selected: merge(this.selected, stored.selected),
        hidden: merge(this.hidden, stored.hidden),
      }
      // A project emptied here must not come back from the stored copy.
      for (const path of Object.keys(stored.configs ?? {})) if (!this.saved[path]) delete out.configs![path]
      for (const path of Object.keys(stored.hidden ?? {})) if (!this.hidden[path]) delete out.hidden![path]
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(out))
      } catch { /* full or unavailable: kept for this session */ }
    },

    /* ---------- runs ---------- */

    /** The live run of a configuration in a project, if one is going on. */
    liveRun(path: string, configId: string): TerminalTab | null {
      return this.runTabs.find(x => x.run!.projectPath === path && x.run!.configId === configId && !x.exited) ?? null
    },

    /**
     * Run a configuration of a project in a tab of the panel. One already running is started again in its own
     * tab, and so is an ended run's tab (like an IDE's rerun). `proxied` forwards its ports here (remote projects).
     */
    run(path: string, configId: string, proxied = false) {
      const config = this.configsFor(path).find(c => c.id === configId)
      if (!config) return
      this.select(path, configId)
      void this.listen()
      const ws = useWorkspace()
      const remote = isEnvPath(path)
      const spec = {
        projectPath: path,
        configId,
        name: config.name,
        command: config.command,
        env: config.env.map(e => ({ ...e })),
        proxied: proxied && remote,
        ports: [...config.ports],
        autoPorts: config.autoPorts,
      }
      const tab = this.runTabs.find(x => x.run!.projectPath === path && x.run!.configId === configId)
      if (tab) {
        // The same tab, with what the configuration says now.
        const restart = tab.run!.restart + 1
        tab.run = { ...spec, restart }
        tab.title = config.name
        tab.cwd = runFolder(path, config.dir)
        this.release(tab.id)
        if (tab.inEditor) ws.moveTerminalToPanel(tab.id)
        else ws.showTerminals(tab.id)
      } else {
        ws.newRunTerminal(runFolder(path, config.dir), { ...spec, restart: 0 })
      }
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

    /** Run the tab's configuration again in it (stopping it first when it still runs). */
    rerun(tabId: string) {
      const tab = useWorkspace().terminalTabs.find(x => x.id === tabId)
      if (!tab?.run) return
      if (this.configsFor(tab.run.projectPath).some(c => c.id === tab.run!.configId)) this.run(tab.run.projectPath, tab.run.configId, tab.run.proxied)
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
        useWorkspace().notify(t('run.forwardFailed', { port }), e instanceof Error ? e.message : String(e))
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
      if (run.proxied) for (const port of run.ports) void this.forward(run.projectPath, port, tabId)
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
          for (const port of portsInOutput(text.slice(0, cut + 1))) void this.forward(run.projectPath, port, tab.id)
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
