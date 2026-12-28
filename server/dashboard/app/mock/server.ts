import type { Send } from '@/api/http'
import { setSend } from '@/api/http'
import { emit, simulateEvents } from '@/api/events'
import { setLeave } from '@/api/leave'
import type { Account, Backup, Device, GithubApp, Invite, Joining, LoreStatus, PersonRow, Role, UpdateInfo } from '@/api/types'
import { simulateAssets } from '@/mock/assets'
import { createMockLore } from '@/mock/lore'
import { createMockEnvs } from '~/composables/mockEnvs'
import type { EnvHost } from '~/types/ipc'

/**
 * Mango Cloud simulated in the browser (`pnpm server:dev`): the endpoints of docs/development/mango-cloud.md with
 * made-up people and machines. Nothing leaves the browser and nothing is real.
 *
 * `?mock=` puts it in a state, kept for the tab: words separated by commas, `?mock=` alone for the usual one.
 *   fresh (needs setup) · signedout · member · empty (nothing set up yet) · nogithub · github-only (you have no password)
 *   lore-absent · lore-installing · lore-failed · lore-trying · lore-install-fails · lore-stopped · update · offline · slow · broken (every read fails)
 *   lore-none (it runs, without a repository) · lore-slow (it doesn't answer in time what is asked about a repository)
 *   with update: update-fails, update-byhand (not set up by the installer) · admin (you are not the owner)
 *   update-unseen (checking finds one) · update-unchecked (not looked yet) · check-fails · check-off (it never looks)
 *   assets-full (nothing can be uploaded) · assets-crawl (uploads take their time)
 *   gh-denied, gh-not-invited, gh-not-member, gh-org-blocked, gh-failed, gh-taken, gh-join: how the next trip to GitHub ends
 * In the console: `mango.set('offline')`, `mango.unset('offline')`, `mango.endSession()`, `mango.assetFrom('grace')`.
 * Any password signs in but "wrong"; any setup code works but "wrong". Device codes: ABCD-EFGH (a computer), PHNE-CODE, LORE-CODE.
 */
const KEY = 'mango.mock'
const MIN = 60_000
const DAY = 24 * 60 * MIN
const now = Date.now()
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const rid = () => Math.random().toString(36).slice(2, 10)

class Refuse extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

export function start() {
  const asked = new URLSearchParams(location.search).get('mock')
  if (asked !== null) sessionStorage.setItem(KEY, asked)
  const flags = new Set((sessionStorage.getItem(KEY) ?? '').split(',').filter(Boolean))
  const save = () => sessionStorage.setItem(KEY, [...flags].join(','))
  const has = (f: string) => flags.has(f)

  const KEY_LINE = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ3kX0m2nQ7Zr5vH8yT4bWc1LpE6sUaD9gFhKjMoNqRt mango-cloud'
  const url = 'https://mango.example.com'
  const people: PersonRow[] = [
    { id: 'p1', handle: 'ada', name: 'Ada Lovelace', role: 'owner', via: 'setup', password: true, github: { login: 'ada-l' }, createdAt: now - 90 * DAY, lastSeenAt: now },
    { id: 'p2', handle: 'grace', name: 'Grace Hopper', role: 'admin', via: 'invite', password: true, github: null, createdAt: now - 60 * DAY, lastSeenAt: now - 3 * 60 * MIN },
    { id: 'p3', handle: 'linus', name: 'Linus Pauling', role: 'member', via: 'github-org', password: false, github: { login: 'lpauling' }, createdAt: now - 8 * DAY, lastSeenAt: now - 2 * DAY },
    { id: 'p4', handle: 'mary', name: 'Mary Anning', role: 'member', via: 'invite', password: true, github: null, createdAt: now - DAY, lastSeenAt: null },
  ]
  if (has('github-only')) people[0]!.password = false
  if (has('empty')) people.splice(1)
  const row = (id: string) => people.find(p => p.id === id)!
  const account = (p: PersonRow): Account => ({ id: p.id, handle: p.handle, name: p.name, role: p.role, github: p.github, via: p.via, password: p.password })
  const person = (p: PersonRow) => ({ id: p.id, handle: p.handle, name: p.name, role: p.role })
  let me: PersonRow | null = has('fresh') || has('signedout') ? null : has('member') ? people[3] ?? people[0]! : has('admin') ? people[1] ?? people[0]! : people[0]!
  let needsSetup = has('fresh')

  let invites: Invite[] = has('empty') ? [] : [{ id: 'i1', label: 'Rosalind, build team', role: 'member', createdAt: now - DAY, expiresAt: now + 6 * DAY, envs: ['forge'] }]
  let devices: Device[] = has('empty') ? [] : [
    { id: 'd1', name: 'ada-workstation', kind: 'desktop', person: person(row('p1')), createdAt: now - 40 * DAY, lastSeenAt: now - 2 * MIN },
    { id: 'd2', name: 'Ada\'s phone', kind: 'phone', person: person(row('p1')), createdAt: now - 12 * DAY, lastSeenAt: now - 26 * 60 * MIN },
    { id: 'd3', name: 'lore on build-box', kind: 'lore', person: person(row('p1')), createdAt: now - 3 * DAY, lastSeenAt: null },
    { id: 'd4', name: 'grace-laptop', kind: 'desktop', person: person(row('p2')), createdAt: now - 20 * DAY, lastSeenAt: now - 5 * DAY },
    { id: 'd5', name: 'Mary\'s phone', kind: 'phone', person: person(row('p4')), createdAt: now - DAY, lastSeenAt: now - 60 * MIN },
  ]
  let backups: Backup[] = has('empty') ? [] : Array.from({ length: 4 }, (_, i) => ({ name: `mango-${new Date(now - i * DAY).toISOString().slice(0, 10)}.db`, size: 4_812_000 - i * 91_000, createdAt: now - i * DAY - 5 * 60 * MIN }))
  let github: GithubApp = has('nogithub') || has('empty') || has('fresh')
    ? { clientId: '', orgs: [], hasSecret: false, callbackUrl: `${url}/api/auth/github/callback` }
    : { clientId: 'Ov23liExample4Client', orgs: ['acme-games'], hasSecret: true, callbackUrl: `${url}/api/auth/github/callback` }
  let joining: Joining | null = null
  const newest = () => (has('update') ? { latest: '0.64.0', url: 'https://example.com/update' } : null)
  const version = () => (has('updated') ? '0.64.0' : '0.63.0')
  let updating: UpdateInfo['run'] = null
  let auto = false
  let checkedAt: number | null = has('update-unchecked') ? null : now - 7 * 60 * MIN
  const updateInfo = (): UpdateInfo => ({ version: version(), update: newest(), possible: !has('update-byhand'), checks: !has('check-off'), checkedAt, auto, run: updating && { ...updating } })
  const requests = new Map([
    ['ABCD-EFGH', { userCode: 'ABCD-EFGH', kind: 'desktop', name: 'studio-mac', createdAt: now - 20_000, address: '203.0.113.7' }],
    ['PHNE-CODE', { userCode: 'PHNE-CODE', kind: 'phone', name: 'Pixel 10', createdAt: now - 50_000, address: '198.51.100.24' }],
    ['LORE-CODE', { userCode: 'LORE-CODE', kind: 'lore', name: 'lore on studio-mac', createdAt: now - 5_000, address: '203.0.113.7' }],
  ])

  /* ---------- Lore ---------- */
  const LATEST = '0.14.0'
  const running = (): LoreStatus => ({ state: 'running', version: has('update') ? '0.13.2' : LATEST, latest: LATEST, port: 41337, url: 'lores://mango.example.com:41337', problem: null, startedAt: now - 3 * DAY, storeBytes: 18_400_000_000, progress: null })
  const absent = (): LoreStatus => ({ state: 'absent', version: null, latest: LATEST, port: 41337, url: null, problem: null, startedAt: null, storeBytes: null, progress: null })
  let lore: LoreStatus = has('lore-absent') || has('empty') ? absent()
    : has('lore-failed') ? { ...running(), state: 'failed', startedAt: null, problem: 'Port 41337 is already used by another program on this server. Stop that program or pick another port.' }
      : has('lore-trying') ? { ...running(), state: 'starting', startedAt: null, problem: 'Port 41337 is already used by another program on this server.' }
      : has('lore-stopped') ? { ...running(), state: 'stopped', startedAt: null }
        : has('lore-installing') ? { ...absent(), state: 'installing', progress: { step: 'Downloading loreserver', done: 41_000_000, total: 96_000_000 } } : running()
  const at = (port: number) => `lores://mango.example.com:${port}`
  async function install(from: LoreStatus) {
    const total = 96_000_000
    for (let done = 0; done <= total; done += 8_000_000) {
      lore = { ...from, state: 'installing', problem: null, progress: { step: 'Downloading loreserver', done, total } }
      await wait(350)
      if (has('lore-install-fails') && done > 30_000_000) {
        lore = { ...from, state: 'failed', progress: null, problem: 'The download stopped: github.com did not answer. Check the server\'s connection.' }
        return
      }
    }
    lore = { ...lore, progress: { step: 'Starting', done: 1, total: 1 } }
    await wait(700)
    lore = { ...running(), version: LATEST, port: from.port, url: at(from.port), startedAt: Date.now(), storeBytes: from.storeBytes ?? 0 }
  }
  async function restart() {
    lore = { ...lore, state: 'starting', problem: null, startedAt: null }
    await wait(1500)
    if (lore.state === 'starting') lore = { ...lore, state: 'running', startedAt: Date.now(), storeBytes: lore.storeBytes ?? 0 }
  }

  const browse = createMockLore({ has, running: () => lore.state === 'running', refuse: (status, code, message) => { throw new Refuse(status, code, message) } })

  /* ---------- environments: the desktop preview's, with a small shell ---------- */
  const shells = new Map<string, { cwd: string; label: string; line: string }>()
  const newPty = () => `pty-${rid()}`
  const prompt = (s: { cwd: string; label: string }) => `\x1b[32m${s.label}\x1b[0m:\x1b[34m${s.cwd.replace(/^\/home\/agent(?=\/|$)/, '~')}\x1b[0m$ `
  const envs = createMockEnvs({
    emit,
    newPty,
    openShell({ cwd, label, banner }) {
      const id = newPty()
      const s = { cwd, label, line: '' }
      shells.set(id, s)
      setTimeout(() => emit('pty://data', { id, data: `${banner}\r\n${prompt(s)}` }), 30)
      return id
    },
  })
  function type(id: string, data: string) {
    const s = shells.get(id)
    if (!s) return envs.ptyInput(id, data)
    const say = (d: string) => emit('pty://data', { id, data: d })
    for (const ch of data) {
      if (ch === '\r') {
        const cmd = s.line.trim()
        s.line = ''
        say('\r\n')
        if (cmd === 'exit') { shells.delete(id); emit('pty://exit', { id, code: 0 }); return }
        if (cmd) say(`\x1b[2msimulated:\x1b[0m ${cmd}\r\n`)
        say(prompt(s))
      }
      else if (ch === '\x7f') { if (s.line) { s.line = s.line.slice(0, -1); say('\b \b') } }
      else if (ch >= ' ') { s.line += ch; say(ch) }
    }
  }
  /* Whose each is, and whom they let in: the preview's machines are Ada's but one, and Mary may use one. */
  const owners = new Map<string, string>([['h-hetzner', 'p2']])
  const guests = new Map<string, Set<string>>([['h-forge', new Set(['p4', 'p2'])], ['h-hetzner', new Set(['p1'])]])
  const ownerOf = (env: string) => owners.get(env) ?? people.find(p => p.role === 'owner')?.id
  const letIn = (env: string) => people.filter(p => guests.get(env)?.has(p.id) && p.id !== ownerOf(env))
  const isIn = (env: string) => ownerOf(env) === me?.id || letIn(env).some(p => p.id === me?.id)
  const accessOf = (env: string) => {
    const owner = people.find(p => p.id === ownerOf(env))
    return owner && owner.id !== me?.id ? { owner: { handle: owner.handle, name: owner.name }, people: [] } : { owner: null, people: letIn(env).map(p => p.name).sort() }
  }
  const guestsOf = (env: string) => {
    const inside = letIn(env)
    const row = (p: PersonRow) => ({ id: p.id, handle: p.handle, name: p.name })
    return { people: inside.map(p => ({ ...row(p), since: now })), others: people.filter(p => !inside.includes(p) && p.id !== ownerOf(env)).map(row) }
  }
  const OWN = ['env_host_save', 'env_host_remove', 'env_share_create', 'env_share_revoke', 'env_machine_setup', 'env_machine_lore', 'env_machine_lore_save']
  const BRINGS = ['env_machine_add', 'env_join', 'env_join_preview']

  async function command(name: string, args: any) {
    if (name === 'env_hosts') return has('empty') ? [] : (await envs(name, args) as EnvHost[]).filter(h => isIn(h.id)).map(h => ({ ...h, access: accessOf(h.id) }))
    const env: string = args.hostId ?? args.input?.hostId ?? args.host?.id ?? (name === 'env_host_remove' ? args.id : '') ?? ''
    if (env && !isIn(env)) throw new Refuse(404, 'not_found', 'There is no such environment, or it is not shared with you.')
    if (env && OWN.includes(name) && ownerOf(env) !== me?.id) throw new Refuse(403, 'not_yours', 'Only its owner may do this.')
    if (BRINGS.includes(name) || (name === 'env_host_save' && !env)) {
      admin()
      const made = await run(name, args)
      if (made?.id) owners.set(made.id, me!.id)
      return made
    }
    return run(name, args)
  }
  async function run(name: string, args: any) {
    if (name === 'pty_write') return type(args.id, String(args.data))
    if (name === 'pty_resize') return null
    if (name === 'pty_kill') { shells.delete(args.id); envs.ptyKill(args.id); return null }
    if (!name.startsWith('env_')) throw new Refuse(404, 'unknown_command', `There is no command ${name}.`)
    try { return await envs(name, args) } catch (e) { throw new Refuse(400, 'failed', e instanceof Error ? e.message : String(e)) }
  }

  /* ---------- the rest ---------- */
  const signed = () => { if (!me) throw new Refuse(401, 'unauthorized', 'Sign in first.'); return me }
  const admin = () => { if (signed().role === 'member') throw new Refuse(403, 'forbidden', 'Only admins may do this.'); return me! }
  const add = (b: any, role: Role, via: PersonRow['via'], password: boolean, login: string | null) => {
    if (people.some(p => p.handle === b.handle)) throw new Refuse(409, 'handle_taken', `The handle ${b.handle} is taken. Pick another.`)
    if (people.some(p => p.name.toLowerCase() === b.name.toLowerCase())) throw new Refuse(409, 'name_taken', 'Someone here has that name already.')
    const p: PersonRow = { id: rid(), handle: b.handle, name: b.name, role, via, password, github: login ? { login } : null, createdAt: Date.now(), lastSeenAt: Date.now() }
    people.push(p)
    me = p
    return { me: account(p) }
  }
  const state = () => ({ version: '0.63.0', publicUrl: url, needsSetup, me: me && account(me), github: github.hasSecret })

  async function answer(method: string, path: string, b: any): Promise<unknown> {
    const p = path.split('?')[0]!
    const last = decodeURIComponent(p.split('/').pop()!)
    if (p === '/api/state') return state()
    if (has('broken') && method === 'GET') throw new Refuse(500, 'internal', 'The database could not be read: disk I/O error.')
    if (p.startsWith('/api/call/')) { signed(); return command(last, b) }
    switch (`${method} ${p}`) {
      case 'POST /api/setup':
        if (b.code === 'wrong') throw new Refuse(403, 'wrong_code', 'That is not the setup code.')
        people.splice(0)
        needsSetup = false
        flags.delete('fresh'); save()
        return add(b, 'owner', 'setup', true, null)
      case 'POST /api/login': {
        if (b.password === 'many') throw new Refuse(429, 'too_many', 'Too many tries. Wait 5 minutes, then try again.')
        const found = people.find(x => x.handle === b.handle)
        if (!found || b.password === 'wrong') throw new Refuse(401, 'wrong_login', 'That handle and password don\'t fit together.')
        me = found
        flags.delete('signedout'); save()
        return { me: account(found) }
      }
      case 'POST /api/logout': me = null; flags.add('signedout'); save(); return null
      case 'PATCH /api/me': {
        const m = signed()
        if (b.password && m.password && b.currentPassword === 'wrong') throw new Refuse(403, 'wrong_password', 'That is not your current password.')
        if (b.name) m.name = b.name
        if (b.password) m.password = true
        return { me: account(m) }
      }
      case 'POST /api/invites/look':
        if (b.token === 'bad') throw new Refuse(404, 'invite_gone', 'This invite was used, taken back or has run out.')
        return { label: 'Rosalind', role: b.token === 'admin' ? 'admin' : 'member', expiresAt: now + 6 * DAY }
      case 'POST /api/invites/accept': return add(b, 'member', 'invite', true, null)
      case 'GET /api/people': admin(); return people.map(x => ({ ...x }))
      case 'GET /api/invites': admin(); return [...invites]
      case 'POST /api/invites': {
        admin()
        const invite: Invite = { id: rid(), label: b.label, role: b.role, createdAt: Date.now(), expiresAt: Date.now() + b.expiresInDays * DAY, envs: [] }
        const hosts = await envs('env_hosts', {}) as EnvHost[]
        invite.envs = hosts.filter(h => b.envs?.includes(h.id) && ownerOf(h.id) === me!.id).map(h => h.name)
        invites = [...invites, invite]
        return { invite, url: `${url}/invite#mgi_${rid()}${rid()}${rid()}` }
      }
      case 'GET /api/devices': { const m = signed(); return devices.filter(d => d.person.id === m.id || (path.endsWith('all=1') && m.role !== 'member')) }
      case 'GET /api/server': signed(); return { version: version(), publicUrl: url, sshPublicKey: KEY_LINE, lore: { state: lore.state, url: lore.url }, planner: { url: `${url}/planner` }, update: newest() }
      case 'GET /api/update': admin(); return updateInfo()
      case 'POST /api/update/check':
        admin()
        await wait(700)
        if (has('check-fails')) throw new Refuse(502, 'no_answer', 'GitHub did not say which version is the newest. Try again in a while.')
        if (has('update-unseen')) { flags.delete('update-unseen'); flags.add('update'); save() }
        checkedAt = Date.now()
        return updateInfo()
      case 'PUT /api/update': admin(); auto = b.auto; return updateInfo()
      case 'POST /api/update': {
        admin()
        const at = { from: version(), to: '0.64.0', at: Date.now() }
        updating = { ...at, state: 'running', reason: '' }
        setTimeout(() => {
          updating = has('update-fails') ? { ...at, state: 'failed', reason: 'start' } : { ...at, state: 'done', reason: '' }
          if (!has('update-fails')) { flags.delete('update'); flags.add('updated'); save() }
        }, 4000)
        return updateInfo()
      }
      case 'GET /api/backups': admin(); return backups
      case 'POST /api/backups': admin(); await wait(600); backups = [{ name: `mango-${new Date().toISOString().slice(0, 10)}-now.db`, size: 4_820_000, createdAt: Date.now() }, ...backups].slice(0, 7); return backups
      case 'GET /api/lore': signed(); return { ...lore }
      case 'GET /api/lore/log': admin(); return { lines: Array.from({ length: 40 }, (_, i) => `2026-12-26T09:${String(i).padStart(2, '0')}:12Z  INFO loreserver::store: revision ${1200 + i} written, ${i * 3 + 4} chunks`) }
      case 'POST /api/lore/install': admin(); void install(lore); await wait(50); return { ...lore }
      case 'POST /api/lore/update': admin(); flags.delete('update'); void install(lore); await wait(50); return { ...lore }
      case 'POST /api/lore/start':
      case 'POST /api/lore/restart': admin(); void restart(); return { ...lore }
      case 'POST /api/lore/stop': admin(); lore = { ...lore, state: 'stopped', startedAt: null }; return { ...lore }
      case 'POST /api/lore/remove': admin(); lore = { ...absent(), port: lore.port, storeBytes: b.deleteData ? null : lore.storeBytes }; return { ...lore }
      case 'PUT /api/lore/settings': admin(); lore = { ...lore, port: b.port, url: lore.version ? at(b.port) : null }; if (lore.version) void restart(); return { ...lore }
      case 'GET /api/github': admin(); return { ...github }
      case 'PUT /api/github': admin(); github = { ...github, clientId: b.clientId, orgs: b.orgs, hasSecret: true }; return { ...github }
      case 'DELETE /api/github': admin(); github = { ...github, clientId: '', orgs: [], hasSecret: false }; return null
      case 'POST /api/auth/github/link': signed(); return { url: 'https://github.example/link' }
      case 'DELETE /api/auth/github/link': { const m = signed(); if (!m.password) throw new Refuse(409, 'only_way_in', 'GitHub is the only way in.'); m.github = null; return null }
      case 'POST /api/auth/github/invite': return { url: `https://github.example/invite?handle=${b.handle}&name=${encodeURIComponent(b.name)}` }
      case 'GET /api/auth/github/join': if (!joining) throw new Refuse(410, 'expired', 'That took too long.'); return joining
      case 'POST /api/auth/github/join': return add(b, 'member', 'github-org', false, joining?.login ?? null)
    }
    if (/^\/api\/lore\/repos(\/|$)/.test(p) && method === 'GET') { signed(); return browse(path) }
    const about = /^\/api\/envs\/([^/]+)\/people(?:\/([^/]+))?$/.exec(p)
    if (about) {
      signed()
      const [env, who] = [decodeURIComponent(about[1]!), about[2]]
      if (!isIn(env)) throw new Refuse(404, 'not_found', 'There is no such environment, or it is not shared with you.')
      if (ownerOf(env) !== me!.id) throw new Refuse(403, 'not_yours', 'Only its owner may do this.')
      const inside = guests.get(env) ?? new Set<string>()
      if (who && method === 'PUT') inside.add(who)
      if (who && method === 'DELETE') inside.delete(who)
      guests.set(env, inside)
      return { ...guestsOf(env), ...(method === 'DELETE' ? { unreachable: who === 'p2' ? ['forge'] : [] } : {}) }
    }
    if (p.startsWith('/api/people/')) {
      admin()
      const i = people.findIndex(x => x.id === last)
      if (method === 'DELETE') { people.splice(i, 1); devices = devices.filter(d => d.person.id !== last); void assets.left(last); return { unreachable: [] } }
      if (b.role) people[i]!.role = b.role
      if (b.keep) people[i]!.via = 'invite'
      return { ...people[i] }
    }
    if (p.startsWith('/api/invites/')) { admin(); invites = invites.filter(x => x.id !== last); return null }
    if (p.startsWith('/api/devices/')) { signed(); const d = devices.find(x => x.id === last); devices = devices.filter(x => x.id !== last); return { unreachable: d?.kind === 'phone' ? ['old-box'] : [] } }
    if (p.startsWith('/api/device/requests/')) {
      signed()
      const r = requests.get(last)
      if (!r) throw new Refuse(404, 'no_request', 'No device is waiting with that code.')
      if (method === 'POST') requests.delete(last)
      return method === 'GET' ? r : null
    }
    throw new Refuse(404, 'not_found', 'There is nothing at this address.')
  }

  const send: Send = async (method, path, body) => {
    if (has('offline')) { await wait(150); throw new TypeError('offline') }
    await wait(has('slow') ? 2500 : 60 + Math.random() * 80)
    // `simulateAssets` answers these.
    if (path.startsWith('/api/assets')) {
      const res = await fetch(path, { method })
      return { status: res.status, body: await res.json() }
    }
    try {
      const said = await answer(method, path, body ?? {})
      return { status: 200, body: said === undefined ? null : structuredClone(said) }
    } catch (e) {
      if (!(e instanceof Refuse)) throw e
      return { status: e.status, body: { error: { code: e.code, message: e.message } } }
    }
  }

  /* GitHub, without going there: the round trip ends as the flags say. */
  setLeave((to) => {
    const target = new URL(to, location.origin)
    // The state asked for in the address is no part of where to go on.
    const next = (target.searchParams.get('next') ?? '/').replace(/[?&]mock=[^&]*/, '')
    const how = [...flags].find(f => f.startsWith('gh-'))?.slice(3)
    const linking = target.pathname === '/link'
    const back = (path: string) => { save(); location.assign(path) }
    if (how === 'join') {
      sessionStorage.setItem(`${KEY}.join`, JSON.stringify({ login: 'rfranklin', name: 'Rosalind Franklin', handle: 'rfranklin', next }))
      return back('/join')
    }
    if (how) return back(`${linking ? '/settings' : '/login'}?error=${how}${next === '/' ? '' : `&next=${encodeURIComponent(next)}`}`)
    flags.delete('signedout')
    back(linking ? '/settings' : target.pathname === '/invite' ? '/' : next)
  })
  joining = JSON.parse(sessionStorage.getItem(`${KEY}.join`) ?? 'null')

  setSend(send)
  simulateEvents()
  const assets = simulateAssets({ people, me: () => me, has })
  Object.assign(window, {
    mango: {
      set: (f: string) => { flags.add(f); save() },
      unset: (f: string) => { flags.delete(f); save() },
      endSession: () => { me = null; assets.endSession() },
      assetFrom: (handle: string) => void assets.assetFrom(handle),
    },
  })
}
