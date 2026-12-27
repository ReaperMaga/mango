import type { EnvHost } from '~/types/ipc'
import type { EnvGuest, ServerLook, ServerPerson, ServerSync, SyncedEnv, SyncedEnvData } from '~/types/mangoCloud'

/**
 * The browser preview's Mango Cloud (`mango_cloud_*`): a server in memory with an entry this computer has too (under
 * another id and an alias) and two it does not have, one of them someone else's, whose sign-in is allowed by itself after a moment. A word in the
 * address picks what it does:
 *
 * - `nowhere`: no server answers. `refused` / `late`: the sign-in is refused, or runs out.
 * - `member`: the person is no admin, and let in to one environment (`old`: by a server that has none for members). `empty`: no Lore server and no environments. `down`: it goes away once connected.
 * - `revoked`: it forgets this computer once connected. `locked`: the machines there don't let anyone in.
 */
interface Context {
  emit(event: string, payload: unknown): void
  call(cmd: string, args: unknown): Promise<any>
}

const KEY = 'mango.mock.server'
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

interface Kept { url: string; me: ServerPerson; sync: ServerSync | null; rev: number; envs: SyncedEnv[] }

/** Everyone else with an account there. */
const PEOPLE: EnvGuest[] = [
  { id: 'per_ada', handle: 'ada', name: 'Ada Marsh' },
  { id: 'per_ben', handle: 'ben', name: 'Ben Okafor' },
  { id: 'per_mia', handle: 'mia', name: 'Mia Lindqvist' },
  { id: 'per_noa', handle: 'noa', name: 'Noa Weiss' },
]

export function createMockServer(ctx: Context) {
  const read = (): Kept | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
  const write = (k: Kept | null) => { if (k) localStorage.setItem(KEY, JSON.stringify(k)); else localStorage.removeItem(KEY) }
  let pending: { url: string } | null = null
  let assets: { url: string; token: string } | null = null
  let tokens = 0
  const changed = () => ctx.emit('mango-cloud://changed', null)
  const is = (word: string) => !!(read()?.url ?? pending?.url)?.includes(word)

  const data = (o: Partial<SyncedEnvData>): SyncedEnvData => ({
    kind: 'incus', name: '', ssh: '', port: null, publicAddress: null, incusRemote: null, tailscaleTags: null, instance: null, ...o,
  })
  const first = (): SyncedEnv[] => [
    data({ name: 'hetzner-ax41', ssh: 'root@203.0.113.24', port: 2222 }),
    data({ name: 'render-farm', ssh: 'ops@render.fruit.dev' }),
    data({ kind: 'machine', name: 'Unity box', ssh: 'ada@unity.fruit.dev', instance: 'unity-box' }),
  ].map((d, i) => ({
    id: `srv-${i + 1}`, rev: i + 1, updatedAt: Date.now(), updatedBy: i === 2 ? 'ada' : 'you', data: d,
    access: i === 2 ? { owner: { handle: 'ada', name: 'Ada Marsh' }, people: [] } : { owner: null, people: i ? [] : ['Mia Lindqvist'] },
  }))

  const connected = (): Kept => {
    const k = read()
    if (!k) throw new Error('This computer is not connected to a Mango Cloud. Connect it in Settings > Mango Cloud.')
    if (is('down')) throw new Error(`${new URL(k.url).host} did not answer in time.`)
    return k
  }

  return async function call(cmd: string, args: any): Promise<unknown> {
    switch (cmd) {
      case 'mango_cloud_account': {
        const k = read()
        return k && { url: k.url, me: k.me, sync: k.sync }
      }
      case 'mango_cloud_connect': {
        await wait(500)
        const typed = String(args.url).trim()
        let url: URL
        try { url = new URL(typed.includes('://') ? typed : `https://${typed}`) } catch { throw new Error('That is not an address. It looks like https://mango.example.com.') }
        if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error('Use the server\'s https:// address. Plain http is only for one on this computer.')
        if (typed.includes('nowhere')) throw new Error(`There is no ${url.host} to be found from here. Check the address and this computer's connection.`)
        pending = { url: url.origin }
        return { userCode: 'KMPX-4827', verificationUrl: `${url.origin}/device?code=KMPX-4827`, device: 'you-laptop' }
      }
      case 'mango_cloud_wait': {
        const mine = pending
        await wait(6000)
        if (!mine || pending !== mine) return 'cancelled'
        const { url } = mine
        const [refused, late, member, empty] = [is('refused'), is('late'), is('member'), is('empty')]
        pending = null
        if (refused) return 'denied'
        if (late) return 'expired'
        const envs = empty ? [] : first().filter(e => !member || e.access?.owner)
        write({ url, me: { id: 'per_0a1b2c3d4e5f', handle: 'you', name: 'You', role: member ? 'member' : 'owner' }, sync: null, rev: envs.length, envs })
        changed()
        return 'connected'
      }
      case 'mango_cloud_cancel': pending = null; return
      case 'mango_cloud_disconnect': {
        await wait(400)
        const told = !is('down')
        for (const h of await ctx.call('env_hosts', {}) as EnvHost[]) if (h.knownHosts) await ctx.call('env_host_remove', { id: h.id })
        write(null)
        assets = null
        changed()
        return { told, unreachable: [] }
      }
      case 'mango_cloud_look': {
        await wait(350)
        const k = read()!
        const none = { problem: null, me: null, version: null, lore: null, envs: null }
        if (is('revoked')) return { ...none, state: 'signedOut' } satisfies ServerLook
        if (is('down')) return { ...none, state: 'offline', problem: `${new URL(k.url).host} did not answer in time.` } satisfies ServerLook
        return {
          ...none, state: 'ok', me: k.me, version: '0.1.0',
          lore: is('empty') ? { state: 'absent', url: null } : { state: 'running', url: `lores://${new URL(k.url).hostname}:41337` },
          // Who is in changes without a new revision of the entry: all of them, each time.
          envs: is('old') && k.me.role === 'member' ? null : { rev: k.rev, envs: k.envs },
        } satisfies ServerLook
      }
      case 'mango_cloud_sync_save': {
        const k = read()
        if (k) write({ ...k, sync: args.sync })
        changed()
        return
      }
      case 'mango_cloud_planner': {
        await wait(300)
        return { url: `${connected().url}/planner`, token: 'pls_preview' }
      }
      case 'mango_cloud_assets': {
        // A real server's, for trying the Asset Browser against one: `{ url, token }`.
        const real = localStorage.getItem('mango.mock.assets')
        if (real) return JSON.parse(real)
        const url = `${connected().url}/api/assets`
        if (assets?.url !== url || assets.token === args.refused) {
          await wait(300)
          assets = { url, token: `mga_preview_${++tokens}` }
        }
        return { ...assets }
      }
      case 'mango_cloud_take': {
        const k = connected()
        await wait(900)
        const e = k.envs.find(x => x.id === args.id)
        if (!e?.data) throw new Error('That environment is no longer on Mango Cloud.')
        if (is('locked')) throw new Error(`${e.data.name} did not answer the server within 30 s.`)
        const d = e.data
        const host: EnvHost = {
          id: e.id, name: d.name, ssh: d.ssh, port: d.port, identityFile: null, incusRemote: d.incusRemote, publicAddress: d.publicAddress,
          tailscale: d.tailscaleTags ? { tags: d.tailscaleTags, authKeyFile: null } : null, knownHosts: `/preview/env-keys/${e.id}.known_hosts`,
          machine: d.instance ? { instance: d.instance, keyFile: '/preview/env-keys/mango-cloud', publicKey: 'ssh-ed25519 AAAA', password: false, lore: null } : null,
        }
        return { host: await ctx.call('env_mock_take', { host }), known: false }
      }
      case 'mango_cloud_drop': return ctx.call('env_host_remove', { id: args.hostId })
      case 'mango_cloud_put': {
        const k = connected()
        await wait(args.letIn ? 900 : 250)
        if (args.letIn && is('locked')) throw new Error('fresh-vps refused the SSH sign-in.')
        const now = k.envs.find(e => e.id === args.id) ?? null
        if (args.base !== (now?.rev ?? 0)) return { entry: now, conflict: true }
        const entry: SyncedEnv = { id: args.id, rev: k.rev + 1, updatedAt: Date.now(), updatedBy: 'you', data: args.data, access: now?.access ?? { owner: null, people: [] } }
        write({ ...read()!, rev: entry.rev, envs: [...k.envs.filter(e => e.id !== args.id), entry] })
        return { entry, conflict: false }
      }
      case 'mango_cloud_people':
      case 'mango_cloud_let_in': {
        const k = connected()
        await wait(300)
        const env = k.envs.find(e => e.id === args.id)
        if (!env?.data || env.access?.owner) throw new Error('That environment is not yours on Mango Cloud.')
        const who = PEOPLE.find(p => p.id === args.person)
        let inside = env.access?.people ?? []
        if (who) {
          inside = [...inside.filter(n => n !== who.name), ...(args.allow ? [who.name] : [])].sort()
          write({ ...read()!, rev: k.rev + 1, envs: k.envs.map(e => (e === env ? { ...e, access: { owner: null, people: inside } } : e)) })
        }
        return {
          people: PEOPLE.filter(p => inside.includes(p.name)).map(p => ({ ...p, since: Date.now() })),
          others: PEOPLE.filter(p => !inside.includes(p.name)),
          ...(who && !args.allow && is('locked') ? { unreachable: [env.data.name] } : {}),
        }
      }
      case 'mango_cloud_destinations':
        return (await ctx.call('env_hosts', {}) as EnvHost[]).filter(h => !h.direct).map(h => ({
          // `forge` is an alias in the preview's ~/.ssh/config; the fresh server is behind a jump host.
          hostId: h.id, ssh: h.ssh.includes('@') ? h.ssh : `you@${h.ssh}.lan`, port: h.port ?? 22, proxied: h.id === 'h-fresh',
        }))
    }
    throw new Error(`The preview has no ${cmd}.`)
  }
}
