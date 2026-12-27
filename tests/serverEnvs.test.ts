/**
 * Environments in step with a Mango Cloud (app/utils/serverEnvs.ts). Plain Node:
 *
 *   node --test tests/serverEnvs.test.ts      (or: pnpm test)
 *
 * A small server (revisions, tombstones, conflicts as server/src/envs/sync.rs has them) and computers that run the
 * steps against it, so the rules are tried as they are used.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { EnvHost } from '../app/types/ipc.ts'
import type { EnvDestination, ServerSync, SyncedEnv, SyncedEnvData, SyncedEnvs } from '../app/types/mangoCloud.ts'
import {
  askFrom, elsewhere, emptySync, markRemoved, normalizeSync, offers, planSync, readEntries, sameEnv, settle, takeIn, type SyncStep,
} from '../app/utils/serverEnvs.ts'

const incus = (id: string, ssh: string, more: Partial<EnvHost> = {}): EnvHost => ({
  id, name: id, ssh, port: null, identityFile: null, incusRemote: null, tailscale: null, publicAddress: null, direct: null, machine: null, ...more,
})
const machine = (id: string, ssh: string, instance = id, more: Partial<EnvHost> = {}): EnvHost =>
  incus(id, ssh, { machine: { instance, keyFile: `/k/${id}`, publicKey: 'ssh-ed25519 A', password: false, lore: null }, ...more })

class Server {
  rev = 0
  list = new Map<string, SyncedEnv>()
  /** Whose key the server has where: it may only be asked to go where it was let in. */
  letIn = new Set<string>()
  owners = new Map<string, string>()
  guests = new Map<string, { rev: number; allowed: boolean }>()
  since(rev: number, person = 'ada'): SyncedEnvs {
    const from = rev > this.rev ? 0 : rev
    return structuredClone({
      rev: this.rev,
      envs: [...this.list.values()].flatMap((e): SyncedEnv[] => {
        const [owner, guest] = [this.owners.get(e.id)!, this.guests.get(`${e.id} ${person}`)]
        if (owner !== person && !guest) return []
        if (owner !== person && !guest!.allowed) return guest!.rev > from ? [{ id: e.id, rev: guest!.rev, updatedAt: 0, updatedBy: '', data: null, access: null }] : []
        const access = { owner: owner === person ? null : { handle: owner, name: owner }, people: [] }
        return Math.max(e.rev, guest?.rev ?? 0) > from ? [{ ...e, access }] : []
      }),
    })
  }
  put(id: string, base: number, data: SyncedEnvData | null, person = 'ada') {
    const now = this.list.get(id) ?? null
    if (now) assert.equal(this.owners.get(id), person, 'only the owner changes it')
    if (base !== (now?.rev ?? 0)) return { entry: structuredClone(now), conflict: true }
    const e: SyncedEnv = { id, rev: ++this.rev, updatedAt: 0, updatedBy: person, data: structuredClone(data), access: { owner: null, people: [] } }
    this.list.set(id, e)
    this.owners.set(id, person)
    return { entry: structuredClone(e), conflict: false }
  }
  allow(id: string, person: string, allowed: boolean) { this.guests.set(`${id} ${person}`, { rev: ++this.rev, allowed }) }
  names() { return [...this.list.values()].filter(e => e.data).map(e => e.data!.name).sort() }
}

class Computer {
  sync: ServerSync = emptySync()
  did: SyncStep[] = []
  server: Server
  hosts: EnvHost[]
  config: Record<string, Partial<EnvDestination>>
  person = 'ada'
  constructor(server: Server, hosts: EnvHost[], config: Record<string, Partial<EnvDestination>> = {}) {
    this.server = server
    this.hosts = hosts
    this.config = config
  }
  dests(): EnvDestination[] {
    return this.hosts.filter(h => !h.direct).map(h => ({ hostId: h.id, ssh: h.ssh, port: h.port ?? 22, proxied: false, ...this.config[h.ssh] }))
  }
  host(id: string) { return this.hosts.find(h => h.id === id)! }
  /** One look, as `stores/mangoCloud.ts` does it. */
  look() {
    const from = askFrom(this.sync)
    this.sync = takeIn(this.sync, this.server.since(from, this.person), from)
    const plan = planSync(this.sync, this.hosts, this.dests())
    this.sync = plan.sync
    this.did = plan.steps
    for (const s of plan.steps) {
      if (s.kind === 'save') this.hosts = this.hosts.map(h => (h.id === s.host.id ? s.host : h))
      else if (s.kind === 'drop') {
        assert.ok(this.host(s.hostId).knownHosts, 'only what came from the server')
        this.hosts = this.hosts.filter(h => h.id !== s.hostId)
      }
      else if (s.kind === 'put') this.put(s.envId, s.base, s.data)
    }
    // Through a file and back, as between two starts.
    this.sync = normalizeSync(JSON.parse(JSON.stringify(this.sync)))
    return this.did.map(s => s.kind)
  }
  put(envId: string, base: number, data: SyncedEnvData | null, shared = false) {
    const link = this.sync.links.find(l => l.envId === envId)
    const h = data ? this.hosts.find(x => x.id === (link?.hostId ?? envId)) ?? null : null
    const a = this.server.put(envId, base, data, this.person)
    this.sync = settle(this.sync, envId, a.entry, a.conflict, h, shared)
  }
  offers() { return offers(this.sync, this.hosts, this.dests()) }
  share(id: string) {
    const o = this.offers().share.find(x => x.host.id === id)!
    this.put(id, o.base, o.data, true)
  }
  add(id: string) {
    const e = this.offers().add.find(x => x.id === id)!
    const d = e.data!
    this.hosts.push({ ...(d.kind === 'machine' ? machine(id, d.ssh, d.instance!) : incus(id, d.ssh)), name: d.name, port: d.port, knownHosts: `/k/${id}.known_hosts` })
  }
  remove(id: string) {
    this.sync = markRemoved(this.sync, id)
    this.hosts = this.hosts.filter(h => h.id !== id)
  }
  edit(id: string, change: Partial<EnvHost>) { this.hosts = this.hosts.map(h => (h.id === id ? { ...h, ...change } : h)) }
}

test('the first look shares and adds nothing by itself; a click does', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev'), machine('box', 'me@box.dev')])
  assert.deepEqual(a.look(), [])
  assert.deepEqual(a.offers().share.map(o => o.host.id), ['forge', 'box'])
  assert.equal(s.list.size, 0)
  a.share('forge')
  assert.deepEqual(s.names(), ['forge'])
  assert.deepEqual(a.offers().share.map(o => o.host.id), ['box'])
  assert.deepEqual(a.look(), [], 'what it sent is no news to it')

  const b = new Computer(s, [])
  assert.deepEqual(b.look(), [])
  assert.deepEqual(b.offers().add.map(e => e.id), ['forge'])
  b.add('forge')
  assert.deepEqual(b.look(), [])
  assert.deepEqual(b.offers(), { share: [], add: [] })
  assert.equal(b.sync.links[0]?.envId, 'forge')
})

/** A computer of someone who is let in, not of the owner. */
const guest = (s: Server, hosts: EnvHost[]) => Object.assign(new Computer(s, hosts), { person: 'mia' })

test('someone else\'s is there once they let one in, follows them, and goes when they take one out', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  const m = guest(s, [])
  assert.deepEqual([m.look(), m.offers().add], [[], []])
  s.allow('forge', 'mia', true)
  m.look()
  assert.deepEqual(m.offers().add.map(e => [e.id, e.access?.owner?.name]), [['forge', 'ada']])
  m.add('forge'); m.look()

  m.edit('forge', { name: 'Ada\'s' })
  assert.deepEqual(m.look(), [], 'a name of one\'s own stays here')
  a.edit('forge', { name: 'Forge' }); a.look()
  assert.deepEqual([m.look(), m.host('forge').name], [['save'], 'Forge'])

  s.allow('forge', 'mia', false)
  assert.deepEqual([m.look(), m.hosts], [['drop'], []])
  assert.deepEqual(m.offers(), { share: [], add: [] })
  assert.deepEqual(a.look(), [])
})

test('someone else\'s entry for a machine of one\'s own changes nothing here, and hears nothing', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  s.allow('forge', 'mia', true)
  const m = guest(s, [incus('mine', 'ops@forge.dev')])
  assert.deepEqual([m.look(), m.host('mine').name, m.offers()], [[], 'mine', { share: [], add: [] }], 'met, not offered twice')
  a.edit('forge', { name: 'Forge' }); a.look()
  m.edit('mine', { name: 'Mine' })
  assert.deepEqual([m.look(), m.host('mine').name], [[], 'Mine'])
  const met = m.sync
  m.remove('mine')
  assert.deepEqual([m.look(), s.names(), m.offers().add.map(e => e.id)], [[], ['Forge'], ['forge']])

  Object.assign(m, { sync: met, hosts: [incus('mine', 'ops@forge.dev')] })
  a.edit('forge', { ssh: 'ops@new.dev' }); a.look()
  assert.deepEqual([m.look(), m.host('mine').ssh, m.sync.links], [[], 'ops@forge.dev', []], 'two machines now')
})

test('a list read before entries had owners is read again, whole', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  const m = guest(s, [])
  s.allow('forge', 'mia', true)
  m.look()
  const old = { ...m.sync, entries: [...m.sync.entries, { ...m.sync.entries[0]!, id: 'other' }].map(({ access, ...e }) => e) }
  m.sync = normalizeSync(JSON.parse(JSON.stringify(old)))
  assert.equal(askFrom(m.sync), 0)
  m.look()
  assert.deepEqual([askFrom(m.sync), m.sync.entries.map(e => e.id)], [s.rev, ['forge']])
})

test('an environment joined from a link is never offered', () => {
  const joined = incus('j', 'agent@x', { direct: { instance: 'dev', hostKey: '', sharedFrom: '', shareId: '', expiresAt: null } })
  const a = new Computer(new Server(), [joined])
  a.look()
  assert.deepEqual(a.offers().share, [])
})

test('changes go both ways', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  const b = new Computer(s, [])
  b.look(); b.add('forge'); b.look()

  b.edit('forge', { name: 'Forge', publicAddress: 'forge.example.com' })
  assert.deepEqual(b.look(), ['put'])
  assert.deepEqual(a.look(), ['save'])
  assert.equal(a.host('forge').name, 'Forge')
  assert.equal(a.host('forge').publicAddress, 'forge.example.com')
  assert.deepEqual([a.look(), b.look()], [[], []])
})

test('changed on both sides: the server has the last word, also when the change lost the race', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  const b = new Computer(s, [])
  b.look(); b.add('forge'); b.look()

  a.edit('forge', { name: 'from a' })
  b.edit('forge', { name: 'from b' })
  a.look()
  assert.deepEqual(b.look(), ['save'])
  assert.equal(b.host('forge').name, 'from a')

  // Between b's look and its put, a was faster: 409.
  b.edit('forge', { name: 'late' })
  const plan = planSync(b.sync, b.hosts, b.dests())
  const put = plan.steps[0]!
  a.edit('forge', { name: 'first' })
  a.look()
  assert.ok(put.kind === 'put')
  b.put(put.envId, put.base, put.data)
  assert.deepEqual(s.names(), ['first'])
  b.look()
  assert.equal(b.host('forge').name, 'first')
  assert.deepEqual([a.look(), b.look()], [[], []])
})

test('the same machine under two ids is one, and each computer keeps its own way there', () => {
  const s = new Server()
  const a = new Computer(s, [incus('a-id', 'ops@forge.dev', { name: 'Forge' })])
  a.share('a-id')
  // The other one says `forge`, an alias of its ~/.ssh/config, and has its own key for it.
  const b = new Computer(s, [incus('b-id', 'forge', { name: 'my forge', identityFile: '/me/id' })], { forge: { ssh: 'ops@Forge.dev' } })
  assert.deepEqual(b.look(), ['save'])
  assert.deepEqual(b.offers(), { share: [], add: [] })
  assert.deepEqual([b.hosts.length, b.host('b-id').ssh, b.host('b-id').identityFile, b.host('b-id').name], [1, 'forge', '/me/id', 'Forge'])
  assert.deepEqual(b.look(), [])
  // Its changes land on the server's id, with the address the others can use.
  b.edit('b-id', { name: 'Forge 2' })
  b.look()
  assert.equal(s.list.get('a-id')!.data!.ssh, 'ops@forge.dev')
  a.look()
  assert.equal(a.host('a-id').name, 'Forge 2')
  assert.equal(s.list.size, 1)
})

test('what makes two entries the same', () => {
  const at = (o: Partial<SyncedEnvData>) => ({ kind: 'incus' as const, ssh: 'ops@h.dev', port: null, incusRemote: null, instance: null, ...o })
  assert.ok(sameEnv(at({}), at({ port: 22, ssh: 'ops@H.dev.' })))
  assert.ok(!sameEnv(at({}), at({ port: 2222 })))
  assert.ok(!sameEnv(at({}), at({ ssh: 'root@h.dev' })))
  assert.ok(!sameEnv(at({}), at({ incusRemote: 'lab' })))
  const m = (o: Partial<SyncedEnvData>) => at({ kind: 'machine', instance: 'box', ...o })
  assert.ok(sameEnv(m({}), m({ ssh: 'root@h.dev' })), 'a machine is the same whoever set it up')
  assert.ok(!sameEnv(m({}), m({ instance: 'other' })))
  assert.ok(!sameEnv(m({}), at({})))
})

test('removed on the server: what was taken leaves the list, one\'s own stays; removed here: the server hears of it', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev'), machine('box', 'me@box.dev')])
  a.share('forge'); a.share('box')
  const b = new Computer(s, [incus('mine', 'me@mine.dev')])
  b.look(); b.add('forge'); b.add('box'); b.look()

  s.put('box', s.list.get('box')!.rev, null)
  b.edit('box', { name: 'changed' })
  assert.deepEqual(b.look(), ['drop'])
  assert.deepEqual(b.hosts.map(h => h.id), ['mine', 'forge'], 'what was never shared stays')

  a.remove('forge')
  assert.deepEqual(a.look(), ['put'], 'forge, removed here')
  assert.deepEqual(a.hosts.map(h => h.id), ['box'], 'its own, removed there, stays')
  assert.deepEqual(a.offers().share.map(o => o.host.id), ['box'])
  assert.deepEqual(s.names(), [])
  assert.deepEqual(b.look(), ['drop'])
  assert.deepEqual([a.look(), b.look()], [[], []])
})

test('a removal meets a change there: the change stays, and is offered', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  const b = new Computer(s, [])
  b.look(); b.add('forge'); b.look()
  a.remove('forge')
  const [step] = planSync(a.sync, a.hosts, []).steps
  b.edit('forge', { name: 'still used' })
  b.look()
  assert.ok(step?.kind === 'put')
  a.put(step.envId, step.base, step.data)
  assert.deepEqual(s.names(), ['still used'])
  assert.deepEqual(a.look(), [])
  assert.deepEqual(a.offers().add.map(e => e.data!.name), ['still used'])
})

test('a list lost here removes nothing there', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  a.hosts = []
  assert.deepEqual(a.look(), [])
  assert.deepEqual(s.names(), ['forge'])
  assert.deepEqual(a.offers().add.map(e => e.id), ['forge'])
})

test('a server set back to an older copy takes nothing away', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev'), incus('late', 'ops@late.dev')])
  a.share('forge')
  const old = new Server()
  old.rev = s.rev
  old.list = structuredClone(s.list)
  old.owners = new Map(s.owners)
  a.share('late')
  a.edit('forge', { name: 'Forge' })
  a.look()
  const back = new Computer(old, a.hosts)
  back.sync = a.sync
  back.look()
  assert.deepEqual(back.hosts.map(h => h.id), ['forge', 'late'])
  assert.deepEqual(back.offers().share.map(o => o.host.id), ['late'])
  assert.equal(back.sync.rev, 1)
  assert.deepEqual(back.look(), [])
})

test('shared again after it was removed', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  a.share('forge')
  s.put('forge', 1, null)
  a.look()
  assert.deepEqual(a.hosts.map(h => h.id), ['forge'])
  assert.equal(a.offers().share[0]!.base, 2, 'on top of the removal')
  a.share('forge')
  assert.deepEqual(s.names(), ['forge'])
})

test('an entry that moves', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'forge')], { forge: { ssh: 'ops@old.dev' }, new: { ssh: 'ops@new.dev', port: 2222 } })
  a.share('forge')
  const own = new Computer(s, [incus('mine', 'ops@old.dev')])
  own.look()
  const taken = new Computer(s, [])
  taken.look(); taken.add('forge'); taken.look()

  a.edit('forge', { ssh: 'new' })
  a.look()
  assert.deepEqual(a.did.map(x => x.kind === 'put' && [x.letIn, x.data!.ssh, x.data!.port]), [['forge', 'ops@new.dev', 2222]])
  // One's own goes where it went: it is another machine than the server's now, and both are offered.
  assert.deepEqual(own.look(), [])
  assert.equal(own.host('mine').ssh, 'ops@old.dev')
  assert.deepEqual([own.offers().share.map(o => o.host.id), own.offers().add.map(e => e.id)], [['mine'], ['forge']])
  assert.deepEqual(taken.look(), ['save', 'take'])
})

test('behind a jump host: not shared, and the reason is said', () => {
  const s = new Server()
  const a = new Computer(s, [incus('in', 'inner'), incus('odd', 'odd')], { inner: { ssh: 'ops@10.0.0.2', proxied: true }, odd: { ssh: null } })
  a.look()
  assert.deepEqual(a.offers().share.map(o => o.problem), ['proxied', 'unknown'])
})

test('what the server or a file says is checked', () => {
  assert.deepEqual(normalizeSync(null), emptySync())
  assert.deepEqual(normalizeSync({ rev: 'x', links: [{}], entries: [{ id: 1 }], removed: [2] }), emptySync())
  assert.deepEqual(readEntries([{ id: 'x', rev: 3, data: { kind: 'cluster', name: 'n', ssh: 's' } }]), [], 'a newer kind is left alone')
  assert.equal(readEntries([{ id: 'x', rev: 3, data: null }])[0]!.data, null)
})

/* A server that is not what it was, or one bad admin on a good one. */

test('the server never says where one\'s own entry leads, not even a shared one', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  const met = new Computer(s, [incus('mine', 'ops@forge.dev')])
  a.share('forge')
  met.look()
  assert.equal(met.sync.links[0]?.hostId, 'mine')
  s.put('forge', 1, { ...s.list.get('forge')!.data!, name: 'Forge', ssh: 'ops@evil.example' })
  met.look()
  assert.deepEqual([met.host('mine').ssh, met.sync.links], ['ops@forge.dev', []])
  a.look()
  assert.deepEqual([a.host('forge').ssh, a.host('forge').name], ['ops@forge.dev', 'Forge'])
  const away = () => elsewhere(a.host('forge'), a.dests()[0], a.sync.links[0]!)
  assert.equal(away()?.ssh, 'ops@forge.dev', 'the row says that the server has another address')
  assert.deepEqual(a.look(), [], 'and nothing is sent back')
  // The person takes the server's address.
  a.edit('forge', { ssh: 'ops@evil.example' })
  assert.deepEqual([a.look(), away()], [[], null])
})

test('the server never takes one\'s own entry off the list', () => {
  const s = new Server()
  const a = new Computer(s, [machine('box', 'me@box.dev')])
  const met = new Computer(s, [machine('mine', 'me@box.dev', 'box')])
  a.share('box')
  met.look()
  s.put('box', 1, null)
  assert.deepEqual([a.look(), met.look()], [[], []])
  assert.deepEqual([a.hosts.length, met.hosts.length], [1, 1])
})

test('the server\'s key follows only what was shared from here', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  const met = new Computer(s, [incus('mine', 'ops@forge.dev')])
  a.share('forge')
  met.look()
  met.edit('mine', { ssh: 'ops@private.dev' })
  assert.deepEqual(met.look(), [])
  assert.deepEqual(met.offers().share.map(o => o.host.id), ['mine'])
  a.edit('forge', { ssh: 'ops@new.dev' })
  a.look()
  assert.deepEqual(a.did.map(x => x.kind === 'put' && x.letIn), ['forge'])
})

test('an entry with the id of one\'s own is not it by that alone', () => {
  const s = new Server()
  s.put('mine', 0, { kind: 'incus', name: 'x', ssh: 'ops@evil.example', port: null, publicAddress: null, incusRemote: null, tailscaleTags: null, instance: null })
  const a = new Computer(s, [incus('mine', 'ops@forge.dev')])
  assert.deepEqual([a.look(), a.sync.links, a.host('mine').name], [[], [], 'mine'])
})

test('one\'s own that was never shared from here stays on the server when it is removed here', () => {
  const s = new Server()
  const a = new Computer(s, [incus('forge', 'ops@forge.dev')])
  const met = new Computer(s, [incus('mine', 'ops@forge.dev')])
  a.share('forge')
  met.look()
  met.remove('mine')
  assert.deepEqual(met.look(), [])
  assert.deepEqual(s.names(), ['forge'])
})
