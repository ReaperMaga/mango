import { defineStore } from 'pinia'
import type { EnvHost } from '~/types/ipc'
import type { EnvDestination, EnvGuests, EnvGuestsChange, ServerAccount, ServerAsked, ServerLook, ServerSync, SyncedEnv } from '~/types/mangoCloud'
import { t } from '~/i18n'
import { call, on, openExternal } from '~/composables/useBackend'
import { useEnvironments } from '~/stores/environments'
import {
  askFrom, elsewhere, emptySync, isMine, markRemoved, normalizeSync, offers, planSync, settle, takeIn, unlink, type EnvOffers, type SyncStep,
} from '~/utils/serverEnvs'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** An entry without the store's proxies in it, which the preview can't copy. */
const plain = (h: EnvHost): EnvHost => JSON.parse(JSON.stringify(h))

/** Why a sign-in ended without a connection. */
export type ServerRefusal = 'denied' | 'expired'

/** One thing after another: a look, a share and a removal all read and write the same notes. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job)
  queue = next.catch(() => {})
  return next
}

/**
 * This computer as a client of a Mango Cloud (Settings > Mango Cloud; docs/development/mango-cloud.md): the
 * connection, what the server has, and the environments kept in step with it. What to do is decided in
 * `utils/serverEnvs.ts`; every request is made by the backend, which alone has the token. Everything here is optional:
 * without a server, or while it is away, Mango's own lists work as ever.
 */
export const useMangoCloud = defineStore('mangoCloud', {
  state: () => ({
    account: null as ServerAccount | null,
    loaded: false,
    /** The last look at it; null until there was one. */
    look: null as ServerLook | null,
    looking: false,
    /** A sign-in waiting for the browser. */
    asked: null as ServerAsked | null,
    connecting: false,
    connectError: null as string | null,
    refusal: null as ServerRefusal | null,
    disconnecting: false,
    destinations: [] as EnvDestination[],
    /** What is being shared, added or removed now, and what went wrong with it, by environment id (a host's here, or an entry's). */
    busy: {} as Record<string, boolean>,
    errors: {} as Record<string, string>,
  }),

  getters: {
    /** `mango.example.com`, as people call it. */
    host: s => (s.account ? s.account.url.replace(/^https?:\/\//, '') : ''),
    sync: (s): ServerSync => s.account?.sync ?? emptySync(),
    isAdmin: s => !!s.account && s.account.me.role !== 'member',
    offers(): EnvOffers {
      return offers(this.sync, useEnvironments().hosts, this.destinations)
    },
    entryOf(): (envId: string) => SyncedEnv | null {
      return envId => this.sync.entries.find(e => e.id === envId) ?? null
    },
    linkOf(): (hostId: string) => ServerSync['links'][number] | null {
      return hostId => this.sync.links.find(l => l.hostId === hostId) ?? null
    },
  },

  actions: {
    /** Where one's own environment leads while the server has another address for it: that address, else null. */
    elsewhere(host: EnvHost) {
      const link = this.linkOf(host.id)
      return link && elsewhere(host, this.destinations.find(d => d.hostId === host.id), link)
    },

    async load() {
      try {
        const a = await call('mango_cloud_account', {})
        this.account = a && { ...a, sync: normalizeSync(a.sync) }
      } catch (e) {
        this.connectError = message(e)
      }
      if (!this.account) this.look = null
      this.loaded = true
    },

    /** Reads the connection and follows it in every window. Answers how to stop. */
    async follow() {
      await this.load()
      return on('mango-cloud://changed', () => {
        void this.load()
        void useEnvironments().load().catch(() => {})
      })
    },

    /* ---------- the connection ---------- */

    /** Sign this computer in: the browser opens on the server's page, and this answers once it is allowed there (or not). */
    async connect(url: string) {
      if (this.connecting) return
      this.connecting = true
      this.connectError = null
      this.refusal = null
      try {
        this.asked = await call('mango_cloud_connect', { url })
        await this.openPage()
        const end = await call('mango_cloud_wait', {})
        if (end === 'denied' || end === 'expired') this.refusal = end
        if (end !== 'connected') return
        await this.load()
        // What was taken before signs in with a new key now: the server has to let it in again.
        const again = useEnvironments().hosts.filter(h => h.knownHosts).map(h => this.linkOf(h.id)?.envId).filter((x): x is string => !!x)
        for (const id of again) void this.add(id)
        await this.refresh()
      } catch (e) {
        this.connectError = message(e)
      } finally {
        this.asked = null
        this.connecting = false
      }
    },
    /** The page to allow this computer on. */
    async openPage() {
      // Nobody can open it from here when this fails; the page shows its address and the code.
      if (this.asked) await openExternal(this.asked.verificationUrl).catch(() => {})
    },
    async cancel() {
      this.asked = null
      await call('mango_cloud_cancel', {})
    },
    /** Sign out. Answers what is left to do by hand: the server not told, or machines that still hold the key. */
    async disconnect() {
      this.disconnecting = true
      try {
        const left = await inTurn(() => call('mango_cloud_disconnect', {}))
        this.errors = {}
        await this.load()
        await useEnvironments().load()
        return left
      } finally {
        this.disconnecting = false
      }
    },

    /* ---------- in step ---------- */

    /**
     * Change the notes: on the newest ones, whichever window wrote them. A change of another window in this very moment
     * could still be lost; the next look finds both sides the same again by their ids.
     */
    async note(change: (sync: ServerSync) => ServerSync) {
      const a = await call('mango_cloud_account', {})
      if (!a) return
      const before = normalizeSync(a.sync)
      const sync = change(before)
      this.account = { ...a, sync }
      if (JSON.stringify(sync) !== JSON.stringify(a.sync)) await call('mango_cloud_sync_save', { sync })
    },

    /** A look at the server, and both sides brought in step. */
    refresh(): Promise<void> {
      if (!this.account) return Promise.resolve()
      return inTurn(async () => {
        if (!this.account) return
        this.looking = true
        try {
          const from = askFrom(this.sync)
          this.look = await call('mango_cloud_look', { since: from })
          const read = this.look.envs
          if (this.look.me && this.account) this.account = { ...this.account, me: this.look.me }
          const envs = useEnvironments()
          await envs.load()
          this.destinations = await call('mango_cloud_destinations', {})
          if (this.look.state !== 'ok' || !read) return
          let steps: SyncStep[] = []
          await this.note((s) => {
            const plan = planSync(takeIn(s, read, from), envs.hosts, this.destinations)
            steps = plan.steps
            return plan.sync
          })
          for (const s of steps) await this.run(s)
          if (steps.length) await envs.load()
        } catch (e) {
          this.look = { state: 'offline', problem: message(e), me: null, version: null, lore: null, envs: null }
        } finally {
          this.looking = false
        }
      })
    },

    async run(step: SyncStep) {
      const id = step.kind === 'save' ? step.host.id : step.kind === 'drop' ? step.hostId : step.envId
      try {
        if (step.kind === 'save') await call('env_host_save', { host: plain(step.host) })
        else if (step.kind === 'drop') await this.leave(step.hostId, false)
        else if (step.kind === 'take') await call('mango_cloud_take', { id: step.envId, linked: this.sync.links.map(l => l.hostId) })
        else await this.put(step.envId, step.base, step.data, step.letIn)
        delete this.errors[id]
      } catch (e) {
        // Said at its row; the next look tries what still differs again.
        this.errors[id] = message(e)
      }
    },

    async put(envId: string, base: number, data: SyncedEnv['data'], letIn: string | null, /** Shared by a click just now. */ host?: EnvHost) {
      const answer = await call('mango_cloud_put', { id: envId, base, data, letIn })
      const link = this.sync.links.find(l => l.envId === envId)
      const h = data ? host ?? useEnvironments().hosts.find(x => x.id === link?.hostId) ?? null : null
      await this.note(s => settle(s, envId, answer.entry, answer.conflict, h, !!host))
      return answer
    },

    /** Off this computer's list, with what its pages keep of it. */
    async leave(hostId: string, signOff: boolean) {
      await call('mango_cloud_drop', { hostId, signOff })
      useEnvironments().forgetHost(hostId)
    },

    /** Do one thing the person asked for, its state at the row of `id`. */
    async at(id: string, job: () => Promise<void>) {
      if (this.busy[id]) return
      this.busy[id] = true
      delete this.errors[id]
      try {
        await inTurn(job)
      } catch (e) {
        this.errors[id] = message(e)
      } finally {
        delete this.busy[id]
      }
    },

    /** Share this computer's environment: the server's key goes onto the machine, then the entry into its list. */
    share(hostId: string) {
      return this.at(hostId, async () => {
        const o = this.offers.share.find(x => x.host.id === hostId)
        if (!o?.data) return
        const first = await this.put(hostId, o.base, o.data, hostId, o.host)
        // It was there and removed since the last look: again, on top of that.
        if (first.conflict && first.entry && !first.entry.data) await this.put(hostId, first.entry.rev, o.data, null, o.host)
      })
    },

    /** Add one of the server's: it lets this computer in to the machine. */
    add(envId: string) {
      return this.at(envId, async () => {
        const e = this.sync.entries.find(x => x.id === envId)
        if (!e?.data) return
        const { host, known } = await call('mango_cloud_take', { id: envId, linked: this.sync.links.filter(l => l.envId !== envId).map(l => l.hostId) })
        const envs = useEnvironments()
        await envs.load()
        // Known here under another name: in step from now on, with the server's last word on its name.
        await this.note(s => settle(s, envId, e, false, host))
        if (known && isMine(e)) await this.run({ kind: 'save', host: { ...host, name: e.data.name } })
        await envs.load()
        void envs.refreshHost(host.id).catch(() => {})
      })
    },

    /** One taken from the server, off this computer only: the server and the others keep it, and it can be added again. */
    removeHere(hostId: string) {
      return this.at(hostId, async () => {
        await this.leave(hostId, true)
        await this.note(s => unlink(s, hostId))
      })
    },

    /** The server has another address for one's own: go there from now on, too. Never without the click. */
    useThere(hostId: string) {
      return this.at(hostId, async () => {
        const [link, host] = [this.linkOf(hostId), useEnvironments().host(hostId)]
        if (!link || !host || host.knownHosts) return
        await call('env_host_save', { host: plain({ ...host, ssh: link.data.ssh, port: link.data.port }) })
        await useEnvironments().load()
        this.destinations = await call('mango_cloud_destinations', {})
        void this.refresh()
      })
    },

    /** Off the server, and so off every computer that took it from there. This computer keeps it when it is its own. */
    removeThere(hostId: string) {
      return this.at(hostId, async () => {
        const link = this.linkOf(hostId)
        if (!link) return
        const answer = await this.put(link.envId, link.rev, null, null)
        if (answer.conflict) throw new Error(t(answer.entry?.data ? 'settings.server.envs.changedThere' : 'settings.server.envs.goneThere'))
        if (useEnvironments().host(hostId)?.knownHosts) await this.leave(hostId, true)
      })
    },

    /** Who is let in to one's own on the server, and who else is there. */
    people(envId: string): Promise<EnvGuests> {
      return call('mango_cloud_people', { id: envId })
    },
    /** Let someone in, or take them out again. */
    async letIn(envId: string, person: string, allow: boolean): Promise<EnvGuestsChange> {
      const now = await call('mango_cloud_let_in', { id: envId, person, allow })
      // The names at its row, without waiting for the next look.
      await inTurn(() => this.note(s => ({
        ...s, entries: s.entries.map(e => (e.id === envId ? { ...e, access: { owner: null, people: now.people.map(p => p.name) } } : e)),
      })))
      return now
    },

    /** One's own entry was removed from Environments: the server is told, now or when it is back. */
    async removed(hostId: string) {
      if (!this.linkOf(hostId)) return
      await inTurn(() => this.note(s => markRemoved(s, hostId)))
      void this.refresh()
    },
  },
})
