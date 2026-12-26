import type {
  EnvComponent, EnvComponentId, EnvCreateInput, EnvDesktop, EnvDirListing, EnvHost, EnvInstance, EnvInstanceAction, EnvJoinPreview, EnvLoginTool,
  EnvHostAddress, EnvHostAddresses, EnvLoreServer, EnvProbe, EnvShare, EnvShareLink, EnvShareVia, EnvUnityEditor, EnvVersion, EnvVersions, LoreSignIn,
  LoreSignInState,
} from '~/types/ipc'
import { GITLAB_COM, normalizeHost } from '~/utils/gitHosts'
import { normalizeLoreServer } from '~/utils/lore'
import { validUnityChangeset, validUnityModule, validUnityVersion } from '~/utils/unity'
import { machineInstanceName } from '~/utils/loreMachine'
import { mockGitlabHosts, mockGitlabHostsSave } from '~/composables/mockHosting'
import { mockMachineLook, mockMachineLoreRun } from '~/composables/mockLore'

/**
 * Remote environments for the browser preview (no Tauri): the `env_*` commands from
 * types/ipc.ts against two made-up master servers whose instances really start, stop,
 * get created and get things installed. Terminal-based commands play plausible output
 * into a fake terminal (the same `pty://data` / `pty://exit` events a real one sends),
 * then change the state the way the real thing would. Nothing leaves the browser.
 * Sharing works too: a share makes a real-looking `mango://join/…` link (made-up keys), and
 * joining one adds a direct host whose one instance is the very instance it was shared from.
 * Single machines (`env_machine_*`) are hosts whose one instance is the machine: one set up
 * with a Lore server in Docker, and new ones that let Mango in once their setup ran.
 */

export interface MockEnvContext {
  emit(event: string, payload: unknown): void
  /** A fresh pty id that nothing answers yet. */
  newPty(): string
  /**
   * Start the preview's fake shell for an instance: `label` is the prompt's `user@host`,
   * `cwd` the folder it starts in. Returns the pty id.
   */
  openShell(opts: { cwd: string; label: string; banner: string }): string
}

const MIN = 60_000
const DAY = 24 * 60 * MIN
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Network-ish latency: a little different every time. */
const latency = (base: number) => wait(base + Math.round(Math.random() * base * 0.6))
const rid = (n = 8) => Math.random().toString(36).slice(2, 2 + n)

/** A single machine's only, as the backend's `MACHINE_ONLY`. */
const MACHINE_ONLY: EnvComponentId[] = ['gpu-desktop', 'unity']

const AGENT_HOME = '/home/agent'
const WORK_DIR = `${AGENT_HOME}/work`

/** What can be installed, in install order. */
const CATALOG: Array<Omit<EnvComponent, 'installed' | 'version' | 'versioned'> & { latest: string; versioned?: boolean }> = [
  { id: 'base', name: 'Base system', description: 'The agent user, git, curl, build tools and a work folder.', requires: [], latest: '2026.11' },
  { id: 'node', name: 'Node.js', description: 'Node.js and npm, official builds from nodejs.org: the current LTS, or the version you pick.', requires: ['base'], latest: '24.11.1', versioned: true },
  { id: 'java', name: 'Java', description: 'A JDK through SDKMAN, for the agent user: the current Temurin LTS, or any vendor and version you pick.', requires: ['base'], latest: '25.0.5.1+2-tem', versioned: true },
  { id: 'claude', name: 'Claude Code', description: "Anthropic's coding agent.", requires: ['base'], latest: '2.4.1' },
  { id: 'codex', name: 'Codex', description: "OpenAI's coding agent.", requires: ['base'], latest: '0.98.0' },
  { id: 'opencode', name: 'OpenCode', description: 'OpenCode, the open-source coding agent. Gets the browser tools when Chromium is installed.', requires: ['base'], latest: '2.4.6' },
  { id: 'gh', name: 'GitHub CLI', description: 'Pull requests, issues and git sign-in.', requires: ['base'], latest: '2.83.1' },
  { id: 'glab', name: 'GitLab CLI', description: "glab, GitLab's own release package: merge requests, issues and git sign-in on gitlab.com and your own GitLab servers.", requires: ['base'], latest: '1.131.0' },
  { id: 'lore', name: 'Lore CLI', description: "lore, Epic Games' version control (a pinned release, checked against its SHA-256): for Lore projects in this environment.", requires: ['base'], latest: '0.14.0' },
  { id: 'lore-server', name: 'Lore server', description: "A Lore server (loreserver) running as a service, its data in /var/lib/lore. It has no sign-in: anyone who can reach it can read and write, so only this server's environments reach it unless you publish it.", requires: ['base'], latest: '0.14.0' },
  { id: 'chromium', name: 'Chromium for agents', description: 'A headless Chromium the agents use to open pages and take screenshots.', requires: ['base', 'node'], latest: '143.0.7499.4' },
  { id: 'desktop', name: 'Desktop', description: 'An XFCE desktop you can view in Mango.', requires: ['base'], latest: 'xfce 4.20' },
  { id: 'gpu-desktop', name: 'GPU desktop', description: "The machine's own screen, drawn by its NVIDIA GPU. Single machines with Ubuntu Desktop only.", requires: ['base'], latest: '580.95.05' },
  { id: 'unity', name: 'Unity', description: "Unity Hub and Unity's command line, and the Editor you pick.", requires: ['base'], latest: '4.0.2' },
  { id: 'docker', name: 'Docker', description: 'Docker Engine with Compose. A container restarts once to allow it.', requires: ['base'], latest: '29.0.2' },
  { id: 'tailscale', name: 'Tailscale', description: "Joins the server's tailnet.", requires: ['base'], latest: '1.90.6' },
]

interface MockInstance extends Omit<EnvInstance, 'ipv4' | 'tailscaleIp' | 'disk'> {
  /** The root disk's size, when set. */
  disk?: string | null
  /** Addresses while it runs (a stopped instance reports none). */
  addr: string
  tsIp: string | null
  /** Installed components and their versions. */
  installed: Partial<Record<EnvComponentId, string>>
  /** Who it is shared with (keys in its agent user's authorized_keys). */
  shares?: EnvShare[]
  /** Its own SSH server is set up (the first share does that, slowly). */
  sshd?: boolean
  /** A machine's SSH server also listens on 22022 (Tailscale SSH takes 22 on the tailnet address). */
  tailnetPort?: boolean
  /** Where its Lore server is published outside the server (the lore-quic and lore-grpc proxy devices). */
  lorePublished?: { address: string; port: number } | null
  /** Its Lore server's sign-in, once set up (`env_lore_auth`). */
  loreAuth?: LoreSignInState | null
  /** Unity Editors installed (`unity install`), by version. */
  unityEditors?: string[]
}

interface MockHost {
  host: EnvHost
  instances: MockInstance[]
  /** The Incus host's own addresses (what a Lore server can be published at). */
  addresses?: EnvHostAddress[]
  /** A host firewall that is on. */
  firewall?: 'ufw' | 'firewalld' | 'nftables'
  /** null: Incus is not installed yet. */
  incusVersion: string | null
  os: string
  /** A single machine: Mango's key is on it (its setup ran), so it signs in as the agent user. */
  machineReady?: boolean
}

/**
 * What a share link carries (the same fields as the backend's `ShareToken`, crates/mango-envs/src/token.rs):
 * `mango://join/` + base64url of this as JSON. The preview's keys are made up.
 */
interface ShareToken { v: 1; id: string; n: string; f: string; h: string; p: number; u: string; k: string; hk: string; e: number }
const JOIN_PREFIX = 'mango://join/'

const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))
const fakeKey = (n: number) => b64url(Array.from({ length: n }, () => String.fromCharCode(33 + Math.floor(Math.random() * 90))).join(''))

/** Read a pasted link the way the backend does: whitespace and line breaks from chat apps don't count. */
function readLink(raw: string): ShareToken {
  const link = String(raw ?? '').replace(/\s+/g, '')
  if (!link) throw new Error('Paste the link you were sent.')
  if (!link.startsWith(JOIN_PREFIX)) throw new Error('That is not a Mango share link. Share links start with mango://join/.')
  let t: ShareToken
  try {
    t = JSON.parse(unb64url(link.slice(JOIN_PREFIX.length)))
  } catch {
    throw new Error('This link is incomplete or damaged. Copy the whole link again; it is one long line.')
  }
  if (t?.v !== 1 || !t.id || !t.n || !t.h || !t.k || !t.hk) throw new Error('This link is incomplete or damaged. Copy the whole link again; it is one long line.')
  return t
}

const now = Date.now()
const all = (ids: EnvComponentId[]) => Object.fromEntries(ids.map(id => [id, CATALOG.find(c => c.id === id)!.latest])) as MockInstance['installed']

const hosts: MockHost[] = [
  {
    host: {
      id: 'h-forge',
      name: 'forge',
      ssh: 'you@forge.lan',
      port: null,
      identityFile: null,
      incusRemote: null,
      tailscale: { tags: ['tag:mango'], authKeyFile: '/root/.config/mango/tailscale.key' },
    },
    incusVersion: '6.18',
    os: 'Ubuntu 24.04.3 LTS',
    addresses: [
      { address: '100.101.7.1', kind: 'tailscale', interface: 'tailscale0' },
      { address: '192.168.1.20', kind: 'private', interface: 'enp3s0' },
    ],
    instances: [
      {
        name: 'dev', kind: 'container', status: 'running', image: 'Ubuntu noble amd64 (20261101_07:42)',
        addr: '10.88.0.12', tsIp: '100.101.7.33', cpus: 4, memory: '8GiB', disk: '40GiB', createdAt: now - 12 * DAY,
        installed: { ...all(['base', 'node', 'claude', 'codex', 'opencode', 'gh', 'glab', 'tailscale']), claude: '2.3.9' },
        sshd: true,
        shares: [
          { id: 'sh-sam', label: 'Sam', via: 'public', endpoint: 'forge.lan:22101', createdAt: now - 2 * DAY, expiresAt: now + 5 * DAY },
          { id: 'sh-ci', label: 'Review bot', via: 'tailscale', endpoint: '100.101.7.33:22022', createdAt: now - 9 * DAY, expiresAt: now - DAY },
        ],
      },
      {
        name: 'lore', kind: 'container', status: 'running', image: 'Ubuntu noble amd64 (20261120_07:42)',
        addr: '10.88.0.44', tsIp: null, cpus: 2, memory: '4GiB', disk: '100GiB', createdAt: now - 2 * DAY,
        installed: all(['base', 'lore-server']),
        lorePublished: { address: '100.101.7.1', port: 41337 },
      },
      {
        name: 'gpu-box', kind: 'vm', status: 'stopped', image: 'Ubuntu noble amd64 cloud (20261028_07:42)',
        addr: '10.88.0.40', tsIp: null, cpus: 8, memory: '16GiB', createdAt: now - 3 * DAY,
        installed: all(['base', 'claude', 'desktop']),
      },
      {
        name: 'scratch', kind: 'container', status: 'running', image: 'Debian trixie amd64 (20261110_05:24)',
        addr: '10.88.0.31', tsIp: null, cpus: null, memory: null, createdAt: now - 5 * 60 * MIN,
        installed: all(['base']),
      },
    ],
  },
  {
    host: {
      id: 'h-hetzner',
      name: 'hetzner-ax41',
      ssh: 'root@203.0.113.24',
      port: 2222,
      identityFile: '~/.ssh/id_ed25519',
      incusRemote: null,
      tailscale: null,
    },
    incusVersion: '6.0.4',
    os: 'Debian GNU/Linux 13 (trixie)',
    addresses: [
      { address: '10.0.0.2', kind: 'private', interface: 'enp7s0' },
      { address: '203.0.113.24', kind: 'public', interface: 'enp1s0' },
      { address: '2a01:4f8::24', kind: 'public', interface: 'enp1s0' },
    ],
    firewall: 'ufw',
    instances: [
      {
        name: 'ci-runner', kind: 'container', status: 'running', image: 'Ubuntu noble amd64 (20261020_07:42)',
        addr: '10.12.4.7', tsIp: null, cpus: 2, memory: '4GiB', createdAt: now - 40 * DAY,
        installed: { ...all(['base', 'node', 'gh', 'codex']), node: '22.21.1', java: '21.0.13+11-tem' },
      },
      {
        name: 'staging', kind: 'vm', status: 'stopped', image: 'Debian trixie amd64 cloud (20261002_05:24)',
        addr: '10.12.4.19', tsIp: null, cpus: 4, memory: '8GiB', createdAt: now - 21 * DAY,
        installed: all(['base', 'node', 'claude', 'desktop']),
      },
    ],
  },
  {
    // A fresh server: reachable over SSH, no Incus yet (Mango offers to install it).
    host: {
      id: 'h-fresh',
      name: 'fresh-vps',
      ssh: 'ops@198.51.100.7',
      port: null,
      identityFile: null,
      incusRemote: null,
      tailscale: null,
    },
    incusVersion: null,
    os: 'Ubuntu 24.04.3 LTS',
    instances: [],
  },
  {
    // A single machine of the user's, set up, with a Lore server in Docker: the machine is the environment.
    host: {
      id: 'h-machine-studio',
      name: 'studio-box',
      ssh: 'you@studio-box.lan',
      port: null,
      identityFile: null,
      incusRemote: null,
      tailscale: null,
      machine: {
        instance: 'studio-box',
        keyFile: '/home/you/.local/share/dev.mango.app/env-keys/h-machine-studio',
        publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPreviewMachineKey mango-machine:h-machine-studio',
        password: false,
        lore: { runtime: 'docker', address: '0.0.0.0', listenPort: 41337, auth: null },
      },
    },
    incusVersion: null,
    os: 'Debian GNU/Linux 13 (trixie)',
    machineReady: true,
    instances: [
      {
        name: 'studio-box', kind: 'container', status: 'running', image: 'Debian GNU/Linux 13 (trixie)',
        addr: '192.168.1.40', tsIp: null, cpus: 16, memory: '64GiB', createdAt: 0,
        installed: all(['base', 'node', 'claude', 'codex', 'gh', 'docker', 'lore-server']),
      },
    ],
  },
  {
    // Joined from someone else's link: one environment, no server, no Incus.
    host: {
      id: 'h-joined-review',
      name: 'review',
      ssh: 'agent@198.51.100.42',
      port: 2203,
      identityFile: null,
      incusRemote: null,
      tailscale: null,
      direct: { instance: 'review', hostKey: 'AAAAC3NzaC1lZDI1NTE5AAAAIMockHostKeyForThePreview', sharedFrom: 'lab/review', shareId: 'sh-lab-review', expiresAt: now + 6 * DAY },
    },
    incusVersion: null,
    os: 'Ubuntu 24.04.3 LTS',
    instances: [
      {
        name: 'review', kind: 'container', status: 'running', image: 'Ubuntu noble amd64 (20261101_07:42)',
        addr: '10.40.0.9', tsIp: null, cpus: 4, memory: '8GiB', createdAt: now - 20 * DAY,
        installed: all(['base', 'node', 'claude', 'gh']),
      },
    ],
  },
]

/** Share ids a joined environment's key was revoked under (by its owner, here in the preview). */
const revoked = new Set<string>()
/** The simulated sign-ins in each instance: an agent's id, or `gh:<host>` / `glab:<host>` (`env_login` adds, `env_agent_auth` and `env_components` report). */
const mockSignIns = new Map<string, Set<string>>([
  ['h-forge/dev', new Set(['claude', 'glab:gitlab.com'])],
  ['h-forge/gpu-box', new Set(['claude'])],
  ['h-machine-studio/studio-box', new Set(['claude', 'codex', 'gh:github.com'])],
  ['h-joined-review/review', new Set(['claude', 'gh:github.com'])],
])
const instanceKeyOf = (hostId: unknown, instance: unknown) => `${String(hostId)}/${String(instance)}`

function hostOf(hostId: string): MockHost {
  const h = hosts.find(x => x.host.id === hostId)
  if (!h) throw new Error('That server is no longer saved in Mango. Add it again.')
  return h
}

function instanceOf(hostId: string, name: string): { h: MockHost; i: MockInstance } {
  const h = hostOf(hostId)
  const i = h.instances.find(x => x.name === name)
  if (!i) throw new Error(`There is no instance called "${name}" on ${h.host.name}.`)
  return { h, i }
}

function mustRun(h: MockHost, i: MockInstance) {
  if (i.status !== 'running') throw new Error(`${i.name} on ${h.host.name} is ${i.status}. Start it first.`)
}

/** A simulated server is unreachable when its address says so (to see the error states). */
const unreachable = (h: EnvHost) => /(^|@)(bad|unreachable|offline)/i.test(h.ssh)

const view = (i: MockInstance): EnvInstance => ({
  name: i.name,
  kind: i.kind,
  status: i.status,
  image: i.image,
  ipv4: i.status === 'running' ? [i.addr] : [],
  tailscaleIp: i.status === 'running' ? i.tsIp : null,
  cpus: i.cpus,
  memory: i.memory,
  disk: i.disk ?? null,
  createdAt: i.createdAt,
})

/** Made-up versions in the shape `env_versions` returns (the real lists come from nodejs.org and SDKMAN). */
function mockVersions(component: EnvComponentId): EnvVersion[] {
  if (component === 'node') {
    const lines: Array<[number, string | null, number, string]> = [
      [26, null, 3, '2026-11'], [25, null, 9, '2026-03'], [24, 'Krypton', 11, '2026-11'], [23, null, 11, '2025-04'],
      [22, 'Jod', 21, '2026-10'], [21, null, 7, '2024-04'], [20, 'Iron', 19, '2026-04'], [18, 'Hydrogen', 20, '2025-03'],
      [16, 'Gallium', 20, '2023-08'], [14, 'Fermium', 21, '2023-02'],
    ]
    const out: EnvVersion[] = []
    for (const [major, lts, minors, last] of lines) {
      for (let m = minors; m >= 0; m--) {
        const patch = m === minors ? 1 : (major + m) % 3
        const [y, mo] = last.split('-').map(Number) as [number, number]
        const back = minors - m
        const date = new Date(Date.UTC(y, mo - 1 - Math.floor(back * 0.7), 10 + (m % 17)))
        out.push({
          id: `${major}.${m}.${patch}`, version: `${major}.${m}.${patch}`, group: `Node.js ${major}`,
          note: lts && m >= Math.floor(minors / 2) ? `LTS ${lts}` : null, date: date.toISOString().slice(0, 10), default: false,
        })
      }
    }
    out.find(v => v.note)!.default = true
    return out
  }
  if (component === 'java') {
    const vendors: Array<[string, string, string[]]> = [
      ['Corretto', 'amzn', ['27.0.1.1.4', '25.0.5.1.2', '21.0.13.1.2', '17.0.21.1.2', '11.0.33.1.1', '8.514.1.1']],
      ['GraalVM CE', 'graalce', ['25.5.5.0+3', '21.0.2', '17.0.9']],
      ['GraalVM Oracle', 'graal', ['25.5.5.0+3', '25.0.5.1', '21.0.0.0', '17.0.12']],
      ['Java.net', 'open', ['28.0.0.0+ea.24', '27.0.1.1', '26.0.0.0+35', '25.0.2.0+10']],
      ['JetBrains', 'jbr', ['25.0.5.0.3+70017', '21.0.11.0+1163125', '17.0.14']],
      ['Liberica', 'librca', ['27.0.1.1+5', '25.0.5.1+2', '25.0.5.1.fx+2', '21.0.13+2', '21.0.13.fx+2', '17.0.21+2', '11.0.33+2', '8.0.512+2']],
      ['Microsoft', 'ms', ['25.0.5', '21.0.13', '17.0.21', '11.0.33']],
      ['Oracle', 'oracle', ['27.0.1', '25.0.5', '21.0.13', '17.0.17']],
      ['SapMachine', 'sapmchn', ['27.0.1', '25.0.5', '21.0.13', '17.0.21', '11.0.33']],
      ['Semeru', 'sem', ['25.0.5', '21.0.13', '17.0.21', '11.0.33', '8.0.512']],
      ['Temurin', 'tem', ['27.0.1+8', '25.0.5.1+2', '21.0.13+11', '17.0.21+10', '11.0.33+8', '8.0.512+7']],
      ['Zulu', 'zulu', ['27.0.1.1+5', '25.0.5.1+2', '25.0.5.0-fx+3.1', '21.0.13.1+2', '21.0.13.0-fx+3.1', '21.0.13.0-crac+3.1', '17.0.21.1+2', '11.0.33.1+1', '8.0.514.0+1']],
    ]
    return vendors.flatMap(([group, dist, versions]) => versions.map(version => ({
      id: `${version}-${dist}`, version, group,
      note: /fx/i.test(version) ? 'JavaFX' : /crac/i.test(version) ? 'CRaC' : /ea/.test(version) ? 'Early access' : null,
      date: null, default: `${version}-${dist}` === '25.0.5.1+2-tem',
    })))
  }
  throw new Error(`${CATALOG.find(c => c.id === component)?.name ?? component} has no versions to pick from.`)
}

/** `ids` plus what they require, in install order. */
function withRequired(ids: EnvComponentId[]): EnvComponentId[] {
  const want = new Set<EnvComponentId>()
  const add = (id: EnvComponentId) => {
    if (want.has(id)) return
    want.add(id)
    CATALOG.find(c => c.id === id)?.requires.forEach(add)
  }
  ids.forEach(add)
  return CATALOG.map(c => c.id).filter(id => want.has(id))
}

const IMAGE_NAMES: Record<string, string> = {
  'images:ubuntu/24.04': 'Ubuntu noble amd64',
  'images:ubuntu/26.04': 'Ubuntu resolute amd64',
  'images:debian/13': 'Debian trixie amd64',
}

function validHost(host: EnvHost): EnvHost {
  const name = host.name.trim()
  const ssh = host.ssh.trim()
  if (!name) throw new Error('Give the server a name.')
  if (!ssh) throw new Error('Enter how to reach the server: user@host, or a Host alias from ~/.ssh/config.')
  if (/\s/.test(ssh) || ssh.startsWith('-')) throw new Error('The SSH address cannot contain spaces or start with "-".')
  if (host.port !== null && !(Number.isInteger(host.port) && host.port > 0 && host.port < 65536)) throw new Error('The port must be a number from 1 to 65535.')
  if (host.tailscale?.tags.some(t => !/^tag:[a-z0-9-]+$/i.test(t))) throw new Error('Tailscale tags look like tag:name.')
  const publicAddress = host.publicAddress?.trim() || null
  if (publicAddress && !/^[\w.:-]+$/.test(publicAddress)) throw new Error('The public address is a host name or an IP address, without spaces.')
  return { ...host, name, ssh, identityFile: host.identityFile?.trim() || null, incusRemote: host.incusRemote?.trim() || null, publicAddress, direct: null }
}

/* ---------- folders inside the instances (env_list_dir, env_prepare_dir) ---------- */

/** Every folder an instance has, as absolute paths, and whether each is a git repository. */
type Tree = Map<string, boolean>

/** The usual top of a Linux system, the same everywhere. */
const SYSTEM_DIRS = ['/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/media', '/mnt', '/opt', '/proc', '/root', '/run', '/srv', '/sys', '/tmp', '/usr', '/usr/local', '/usr/share', '/var', '/var/log', '/var/lib']

/** What is in `~/work` per instance, by name: [folder, is a git repo, its sub-folders]. */
const WORK: Record<string, Array<[string, boolean, string[]]>> = {
  dev: [
    ['shop', true, ['src', 'src/components', 'src/pages', 'public', 'tests', 'scripts', 'node_modules']],
    ['api', true, ['cmd', 'internal', 'internal/http', 'internal/store', 'migrations', 'deploy']],
    ['docs-site', true, ['content', 'content/guides', 'static', 'themes']],
    ['playground', false, ['notes', 'sketches']],
  ],
  'gpu-box': [
    ['vision-train', true, ['data', 'notebooks', 'models', 'scripts']],
    ['datasets', false, ['coco', 'imagenet-mini']],
  ],
  'ci-runner': [
    ['runner-config', true, ['jobs', 'templates']],
  ],
  staging: [
    ['shop', true, ['src', 'public', 'deploy']],
  ],
  review: [
    ['shop', true, ['src', 'src/components', 'tests', 'node_modules']],
    ['pr-1482', true, ['src', 'tests']],
  ],
}

const trees = new Map<string, Tree>()

function treeOf(hostId: string, i: MockInstance): Tree {
  const key = `${hostId}/${i.name}`
  let t = trees.get(key)
  if (t) return t
  t = new Map<string, boolean>()
  for (const d of SYSTEM_DIRS) t.set(d, false)
  for (const d of [AGENT_HOME, `${AGENT_HOME}/.cache`, `${AGENT_HOME}/.config`, `${AGENT_HOME}/.local`, `${AGENT_HOME}/bin`, WORK_DIR]) t.set(d, false)
  for (const [name, git, subs] of WORK[i.name] ?? []) {
    t.set(`${WORK_DIR}/${name}`, git)
    for (const sub of subs) t.set(`${WORK_DIR}/${name}/${sub}`, false)
  }
  trees.set(key, t)
  return t
}

/** An absolute, normalised path: `~` is the agent's home, `.` and `..` are resolved. */
function resolveDir(raw: string): string {
  let s = String(raw ?? '').trim()
  if (!s) throw new Error('Enter a folder.')
  if (s === '~' || s.startsWith('~/')) s = AGENT_HOME + s.slice(1)
  else if (!s.startsWith('/')) s = `${WORK_DIR}/${s}`
  const parts: string[] = []
  for (const p of s.split('/')) {
    if (!p || p === '.') continue
    if (p === '..') parts.pop()
    else parts.push(p)
  }
  return `/${parts.join('/')}`
}

const parentOf = (dir: string) => (dir === '/' ? null : dir.slice(0, dir.lastIndexOf('/')) || '/')

/** Adds `dir` and every folder above it. */
function mkdirs(t: Tree, dir: string) {
  for (let d: string | null = dir; d && d !== '/'; d = parentOf(d)) if (!t.has(d)) t.set(d, false)
}

function children(t: Tree, dir: string): string[] {
  const prefix = dir === '/' ? '/' : `${dir}/`
  return [...t.keys()].filter(p => p.startsWith(prefix) && p !== dir && !p.slice(prefix.length).includes('/'))
}

/** `forge/dev`: where a share link says it is from. */
/** Where a link says it comes from: a machine by its own name (it is its one environment). */
const sharedFrom = (h: MockHost, i: MockInstance) => (h.host.machine ? h.host.name : `${h.host.name}/${i.name}`)

/** A placeholder for the instance's desktop: what the iframe shows in the preview. */
function desktopPage(instance: string, host: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${instance} desktop</title><style>
html,body{margin:0;height:100%;background:#151515;color:#e8e8e8;font:14px/1.6 system-ui,sans-serif}
body{display:grid;place-items:center}
main{max-width:46ch;text-align:center;padding:24px}
h1{font-size:16px;font-weight:600;margin:0 0 6px}
p{margin:0;color:#a3a3a3}
code{font:12.5px ui-monospace,monospace;color:#e8e8e8}
</style></head><body><main><h1>Simulated desktop</h1>
<p>The desktop of <code>${instance}</code> on <code>${host}</code> appears here inside the Mango app, through noVNC. The browser preview has nothing to connect to.</p>
</main></body></html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

/** Steps with a meaning of their own in `play`: wait for what is typed, and stop with an error. */
const ASK = '\0ask'
const FAIL = '\0fail'
/** Components whose first install fails in an instance called `broken` (to see the error states). */
const failedOnce = new Set<string>()

/** The first section line of each recipe (crates/mango-envs/src/recipes.rs): what the app follows an install by. */
const SECTIONS: Record<EnvComponentId, string> = {
  'base': 'Base system: the agent user, git, curl and build tools',
  'node': 'Node.js (official build from nodejs.org)',
  'java': 'Java (SDKMAN, for the agent user)',
  'gh': "GitHub CLI (from GitHub's apt repository)",
  'glab': "GitLab CLI (glab, from GitLab's release packages)",
  'lore': 'Lore CLI (lore, a pinned release from GitHub)',
  'lore-server': 'Lore server (loreserver, a pinned release from GitHub, as a service)',
  'claude': 'Claude Code (install or update)',
  'codex': 'Codex (install or update)',
  'opencode': 'OpenCode (install or update)',
  'chromium': "Chromium for agents: headless Chromium and Playwright's MCP server",
  'desktop': 'Desktop: XFCE, TigerVNC and noVNC (localhost only)',
  'gpu-desktop': "GPU desktop: the machine's own screen (GDM on X11, NVIDIA), shared through x11vnc and noVNC (localhost only)",
  'unity': "Unity Hub and Unity's command line (from Unity's apt repository)",
  'docker': "Docker Engine (from Docker's apt repository)",
  'tailscale': 'Tailscale',
}

export function createMockEnvs(ctx: MockEnvContext) {
  const out = (id: string, line: string) => ctx.emit('pty://data', { id, data: `${line}\r\n` })

  /** The scripts playing into terminals, by pty id: what a kill ends and typing reaches (`ptyKill`, `ptyInput`). */
  const playing = new Map<string, { timer: ReturnType<typeof setTimeout> | undefined; answer: (() => void) | null }>()

  /** Play `steps` into terminal `id` (each after its delay; `ASK` waits for Enter), then exit with `code`. A step may say `FAIL`. */
  function play(id: string, steps: Array<[number, string | (() => void)]>, code = 0) {
    const run = { timer: undefined as ReturnType<typeof setTimeout> | undefined, answer: null as (() => void) | null }
    playing.set(id, run)
    const end = (c: number) => { playing.delete(id); ctx.emit('pty://exit', { id, code: c }) }
    const next = (n: number) => {
      const step = steps[n]
      run.timer = setTimeout(() => {
        if (!step) return end(code)
        if (step[1] === FAIL) {
          out(id, '\x1b[1;31mMango: the step above failed. Running the install again is safe.\x1b[0m')
          return end(1)
        }
        if (step[1] === ASK) { run.answer = () => { run.answer = null; next(n + 1) }; return }
        if (typeof step[1] === 'string') out(id, step[1])
        else step[1]()
        next(n + 1)
      }, (n === 0 ? 120 : 0) + (step ? step[0] : 200))
    }
    next(0)
  }
  function ptyKill(id: string) {
    clearTimeout(playing.get(id)?.timer)
    playing.delete(id)
  }
  function ptyInput(id: string, data: string) {
    if (data.includes('\x03')) {
      if (playing.has(id)) { ptyKill(id); ctx.emit('pty://exit', { id, code: 130 }) }
    } else if (data.includes('\r')) playing.get(id)?.answer?.()
  }

  const dim = (s: string) => `\x1b[2m${s}\x1b[0m`
  const ok = (s: string) => `\x1b[32m✓\x1b[0m ${s}`
  const head = (s: string) => `\x1b[1m==> ${s}\x1b[0m`

  /** The output of installing `ids` (already with what they require), marking each installed as it finishes. */
  function installSteps(id: string, i: MockInstance, ids: EnvComponentId[], versions: EnvVersions = {}, unity: EnvUnityEditor | null = null): Array<[number, string | (() => void)]> {
    const steps: Array<[number, string | (() => void)]> = []
    for (const cid of ids) {
      const c = CATALOG.find(x => x.id === cid)!
      const had = i.installed[cid]
      // A picked version, else what is there (an update keeps it), else the default.
      const to = versions[cid] ?? (c.versioned && had ? had : c.latest)
      steps.push([300, head(SECTIONS[cid])])
      if (i.name === 'broken' && cid === 'codex' && !failedOnce.has(i.name)) {
        steps.push([500, dim('curl -fsSL https://chatgpt.com/codex/install.sh | sh')], [700, () => { failedOnce.add(i.name); out(id, 'curl: (6) Could not resolve host: chatgpt.com') }], [100, FAIL])
        return steps
      }
      if (cid === 'base') steps.push([500, dim('apt-get install -y git curl ca-certificates build-essential sudo')], [700, 'Setting up git (1:2.47.1-1) ...'])
      else if (cid === 'node') steps.push([450, dim(`curl -fsSL https://nodejs.org/dist/v${to}/node-v${to}-linux-x64.tar.xz`)], [650, `node-v${to}-linux-x64.tar.xz: OK`], [300, `Node.js v${to}, npm 11.6.2`])
      else if (cid === 'java') steps.push([450, dim(had ? 'sdk selfupdate' : 'curl -fsSL "https://get.sdkman.io?ci=true" | bash')], [650, `Installing: java ${to}`], [500, 'Done installing!'], [300, `Setting java ${to} as default.`])
      else if (cid === 'claude') steps.push([450, dim('curl -fsSL https://claude.ai/install.sh | bash')], [600, `Installing Claude Code to ${AGENT_HOME}/.local/bin`])
      else if (cid === 'codex') steps.push([450, dim('curl -fsSL https://chatgpt.com/codex/install.sh | sh')], [600, `Installed codex to ${AGENT_HOME}/.local/bin/codex`])
      else if (cid === 'opencode') steps.push([450, dim('curl -fsSL https://opencode.ai/v2/install | bash')], [600, `Installed opencode to ${AGENT_HOME}/.local/bin/opencode`])
      else if (cid === 'gh') steps.push([450, dim('apt-get install -y gh')], [500, 'Setting up gh (2.83.1) ...'])
      else if (cid === 'glab') steps.push([450, dim('curl -fsSL https://gitlab.com/gitlab-org/cli/-/releases/v1.131.0/downloads/glab_1.131.0_linux_amd64.deb')], [400, 'glab_1.131.0_linux_amd64.deb: OK'], [500, 'Setting up glab (1.131.0) ...'])
      else if (cid === 'lore') steps.push([450, dim('curl -fsSL https://github.com/EpicGames/lore/releases/download/v0.14.0/lore-v0.14.0-x86_64-unknown-linux-gnu.tar.gz')], [400, 'lore 0.14.0+2389'])
      else if (cid === 'lore-server') steps.push([450, dim('curl -fsSL https://github.com/EpicGames/lore/releases/download/v0.14.0/loreserver-v0.14.0-x86_64-unknown-linux-gnu.tar.gz')], [500, 'Created the system user lore.'], [600, "loreserver 0.14.0 is running on port 41337 (UDP and TCP). It has no sign-in: only this server's environments reach it, unless you publish it from its page in Mango."])
      else if (cid === 'chromium') steps.push([450, dim('npm install -g @playwright/mcp@latest')], [800, 'Downloading Chromium 143.0.7499.4 (playwright build)'], [400, 'Claude Code has the chromium MCP server.'])
      else if (cid === 'desktop') steps.push([500, dim('apt-get install -y xfce4 tigervnc-standalone-server novnc chromium')], [900, 'Setting up xfce4 (4.20) ...'], [400, 'noVNC listening on 127.0.0.1:6080'], [0, () => { delete i.installed['gpu-desktop'] }])
      else if (cid === 'gpu-desktop') {
        steps.push(
          [400, 'NVIDIA GeForce GTX 1060 6GB, 580.95.05'],
          [500, dim('apt-get install -y x11vnc novnc websockify mesa-utils')],
          [300, () => { delete i.installed.desktop; out(id, 'The Desktop (Xvnc) is off: the GPU desktop uses its ports.') }],
          [500, head('GDM: X11, and the agent user logged in by itself')],
          [900, 'The agent user\'s session: DISPLAY=:0 XAUTHORITY=/run/user/1001/gdm/Xauthority'],
          [400, 'OpenGL renderer: NVIDIA GeForce GTX 1060 6GB/PCIe/SSE2'],
        )
      }
      else if (cid === 'unity') {
        steps.push([450, dim('apt-get install -y unityhub unity-cli')], [500, 'Unity Hub 4.0.2, Unity CLI 1.3.0'])
        if (unity) {
          const mods = unity.modules.length ? ` -m ${unity.modules.join(' ')}` : ''
          const has = (i.unityEditors ?? []).includes(unity.version)
          steps.push(
            [400, head(has ? `Unity ${unity.version}: adding modules (${unity.modules.join(' ')})` : `Unity ${unity.version} (${unity.changeset}) for the agent user: a download of several GB. Answer its license questions below.`)],
            [300, dim(has ? `unity install-modules --editor-version ${unity.version}${mods} --cm` : `unity install ${unity.version} -c ${unity.changeset}${mods} --cm`)],
            [1400, `Installed Unity ${unity.version} ${dim('(simulated)')}`],
            [0, () => { if (!has) i.unityEditors = [unity.version, ...(i.unityEditors ?? [])] }],
          )
        }
      }
      else if (cid === 'docker') steps.push([450, dim('apt-get install -y docker-ce docker-compose-plugin')], [600, 'Setting up docker-ce (5:29.0.2-1~ubuntu.24.04~noble) ...'], [300, 'The agent user can run docker (in new shells and chats).'])
      else if (cid === 'tailscale') steps.push([450, dim('curl -fsSL https://tailscale.com/install.sh | sh')], [600, 'Installing Tailscale for ubuntu noble'])
      steps.push([350, () => {
        i.installed[cid] = to
        out(id, ok(`${c.name} ${to}`))
      }])
    }
    return steps
  }

  /** Refuse what the backend refuses: a bad address or port, or a port another instance publishes at. */
  function checkPublish(h: MockHost, self: MockInstance | null, address: string, port: number) {
    const a = address.trim().replace(/^\[|\]$/g, '')
    const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(a) && a.split('.').every(n => Number(n) <= 255)
    if ((!v4 && !a.includes(':')) || /^127\.|^::1$/.test(a)) {
      throw new Error(`"${address}" is not an address of the server. Pick one of its addresses, or 0.0.0.0 for all of them.`)
    }
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`Pick a port from 1024 to 65535 (not ${port}).`)
    if (h.instances.some(x => x !== self && x.lorePublished?.port === port)) {
      throw new Error(`Port ${port} is already in use on the server (by another program, or another environment's published port). Pick another port.`)
    }
  }

  /** The create terminal's lines for publishing a new Lore server. */
  function publishSteps(id: string, h: MockHost, i: MockInstance, address: string, port: number): Array<[number, string | (() => void)]> {
    const steps: Array<[number, string | (() => void)]> = [
      [300, head(`Publishing the Lore server outside this server: ${address} port ${port} (UDP and TCP)`)],
      [400, dim(`incus config device add ${i.name} lore-quic proxy listen=udp:${address}:${port} connect=udp:127.0.0.1:41337`)],
      [300, dim(`incus config device add ${i.name} lore-grpc proxy listen=tcp:${address}:${port} connect=tcp:127.0.0.1:41337`)],
    ]
    if (h.firewall === 'ufw') steps.push([200, `ufw is active on this server: open the port with  sudo ufw allow ${port}/udp && sudo ufw allow ${port}/tcp`])
    steps.push([200, () => {
      i.lorePublished = { address, port }
      out(id, `A cloud provider's firewall or security group (which Mango can't see) has to allow UDP and TCP port ${port} too.`)
    }])
    return steps
  }

  /** What `env_lore_server` says about an instance. */
  function loreView(h: MockHost, i: MockInstance): EnvLoreServer {
    const installed = !!i.installed['lore-server']
    const running = installed && i.status === 'running'
    const p = i.lorePublished ?? null
    const url = (host: string, port: number) => `lore://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}${port === 41337 ? '' : `:${port}`}`
    const named = h.host.publicAddress || h.host.ssh.slice(h.host.ssh.lastIndexOf('@') + 1)
    const outside = p ? (p.address === '0.0.0.0' || p.address === '[::]' ? named : p.address) : null
    const auth = i.loreAuth ? structuredClone(i.loreAuth) : null
    const outsideUrl = (port: number) => (auth?.on && auth.domain ? `lores://${auth.domain}${port === 443 ? '' : `:${port}`}` : url(outside!, port))
    return {
      installed,
      version: i.installed['lore-server'] ?? null,
      running,
      insideUrl: url(`${i.name}.incus`, 41337),
      insideIpUrl: i.status === 'running' ? url(i.addr, 41337) : null,
      published: p && outside
        ? { address: p.address, port: p.port, url: outsideUrl(p.port), urlNote: null, reachable: running && p.address !== '0.0.0.0', complete: true, web: !!auth?.on }
        : null,
      firewall: p && h.firewall
        ? { kind: h.firewall, commands: h.firewall === 'ufw' ? [`sudo ufw allow ${p.port}/udp && sudo ufw allow ${p.port}/tcp`] : [] }
        : null,
      addresses: structuredClone(h.addresses ?? []),
      publishNote: h.host.direct ? 'This environment was shared with you: only its owner can publish its Lore server.' : null,
      auth,
    }
  }

  /** What `env_lore_auth` prints and does (passwords and the secret are "typed" in the terminal). */
  function loreAuthSteps(id: string, i: MockInstance, action: string, signIn: LoreSignIn | null, email: string | null): Array<[number, string | (() => void)]> {
    const steps: Array<[number, string | (() => void)]> = []
    const a = i.loreAuth
    const asked = (what: string) => `${what}: ${dim('(simulated: typed here, on the server)')}`
    switch (action) {
      case 'setup': {
        const s = signIn!
        steps.push(
          [0, head(`Publishing TCP ports 80 and 443 at ${i.lorePublished?.address ?? '0.0.0.0'} (Let's Encrypt and the sign-in pages)`)],
          [300, head(`Lore sign-in for ${s.domain} (Dex 2.45.1 and Caddy 2.11.9)`)],
          [400, 'Downloading Caddy 2.11.9'],
          [400, 'Downloading Dex 2.45.1'],
        )
        if (s.github && (!a?.githubSecret || a.github?.clientId !== s.github.clientId)) {
          steps.push([300, `Paste the client secret of the GitHub OAuth app ${s.github.clientId} (it is not shown; Enter when done).`], [500, asked('Client secret')])
        }
        if (s.passwords && email && !a?.users.includes(email)) {
          steps.push([300, `Choose the password ${email} signs in to Lore with (it is not shown).`], [300, asked('Enter password')], [300, asked('Confirm password')], [200, `${email} can sign in with that password.`])
        }
        steps.push(
          [400, `Waiting for Let's Encrypt's certificate for ${s.domain} (up to 3 minutes)...`],
          [900, 'Caddy has the certificate.'],
          [200, head('Restarting the Lore server')],
          [400, () => {
            const users = s.passwords ? [...(a?.users ?? []), ...(email && !a?.users.includes(email) ? [email] : [])] : (a?.users ?? [])
            i.loreAuth = { on: true, domain: s.domain, passwords: s.passwords, github: s.github, githubSecret: !!s.github || !!a?.githubSecret, certificate: true, users }
            out(id, `Sign-in is on. Clients use lores://${s.domain}:${i.lorePublished?.port ?? 41337} and sign in with: lore login lores://${s.domain}:${i.lorePublished?.port ?? 41337}`)
          }],
          [200, ok(`Done ${dim('(simulated: the browser preview sets up nothing)')}`)],
        )
        break
      }
      case 'off':
        steps.push(
          [0, head("Turning the Lore server's sign-in off")],
          [300, head('Restarting the Lore server')],
          [300, () => { if (i.loreAuth) i.loreAuth = { ...i.loreAuth, on: false }; out(id, 'Sign-in is off: anyone who reaches the server can read and write again.') }],
          [200, 'Ports 80 and 443 are no longer published.'],
        )
        break
      case 'user-add':
        steps.push(
          [0, `Choose the password ${email} signs in to Lore with (it is not shown).`],
          [300, asked('Enter password')], [300, asked('Confirm password')],
          [200, () => { if (i.loreAuth && email && !i.loreAuth.users.includes(email)) i.loreAuth.users.push(email); out(id, `${email} can sign in with that password.`) }],
        )
        break
      case 'user-remove':
        steps.push([0, () => { if (i.loreAuth) i.loreAuth.users = i.loreAuth.users.filter(u => u !== email); out(id, `${email} can no longer sign in with a password (a sign-in they already have ends within an hour).`) }])
        break
      case 'github-secret':
        steps.push([0, `Paste the client secret of the GitHub OAuth app ${a?.github?.clientId ?? ''} (it is not shown; Enter when done).`], [400, asked('Client secret')], [200, () => {
          if (i.loreAuth) i.loreAuth.githubSecret = true
          out(id, 'Dex uses the new secret.')
        }])
        break
    }
    return steps
  }

  async function call(cmd: string, args: any): Promise<any> {
    switch (cmd) {
      case 'env_hosts':
        await latency(40)
        return hosts.map(h => structuredClone(h.host))

      case 'env_host_save': {
        await latency(120)
        const given = args.host as EnvHost
        if (given.id && hostOf(given.id).host.direct) {
          // A joined environment: only its name is the user's to change; the rest came from the link.
          const h = hostOf(given.id)
          const name = given.name.trim()
          if (!name) throw new Error('Give it a name.')
          h.host = { ...h.host, name }
          return structuredClone(h.host)
        }
        if (!given.id && given.direct) throw new Error('Join a shared environment with its link instead.')
        if (!given.id && given.machine) throw new Error('Add a single machine with Add machine instead.')
        if (given.id && hostOf(given.id).host.machine) {
          // A machine: its name and how to reach the user's own account change; its key and Lore server stay.
          const h = hostOf(given.id)
          const checked = validHost({ ...given, machine: null })
          if (given.machine?.password && checked.identityFile) throw new Error('Pick a key file or a password, not both.')
          h.host = { ...checked, incusRemote: null, machine: { ...h.host.machine!, password: !!given.machine?.password } }
          return structuredClone(h.host)
        }
        const host = validHost(given)
        if (!host.id) {
          const saved = { ...host, id: `h-${rid()}` }
          hosts.push({ host: saved, instances: [], incusVersion: null, os: 'Ubuntu 24.04.3 LTS' })
          return structuredClone(saved)
        }
        const h = hostOf(host.id)
        h.host = host
        return structuredClone(host)
      }

      case 'env_machine_look': {
        if (args.hostId) {
          const h = hostOf(args.hostId)
          if (!h.machineReady) throw new Error(`${h.host.name} does not let Mango in as the agent user yet. (simulated)`)
          return { ...(await mockMachineLook({ ssh: h.host.ssh, port: h.host.port, identityFile: null, password: false })), agent: true, lore: h.host.machine?.lore?.runtime === 'service' ? 'service' : h.host.machine?.lore ? 'docker' : null }
        }
        if (args.access?.password) throw new Error('Mango can\'t look at a machine that wants a password without a terminal: its setup shows what it finds.')
        return mockMachineLook(args.access)
      }

      case 'env_machine_add': {
        await latency(150)
        const input = args.input as { name: string; ssh: string; port: number | null; identityFile: string | null; password: boolean }
        const name = input.name.trim() || input.ssh.trim().slice(input.ssh.trim().lastIndexOf('@') + 1)
        const checked = validHost({ id: '', name, ssh: input.ssh, port: input.port, identityFile: input.identityFile, incusRemote: null, tailscale: null })
        if (input.password && checked.identityFile) throw new Error('Pick a key file or a password, not both.')
        const same = hosts.find(x => x.host.machine && x.host.ssh === checked.ssh && x.host.port === checked.port)
        if (same) throw new Error(`${checked.ssh} is in the list already, as "${same.host.name}".`)
        const id = `h-${rid()}`
        const instance = machineInstanceName(checked.name)
        const host: EnvHost = {
          ...checked, id,
          machine: { instance, keyFile: `/home/you/.local/share/dev.mango.app/env-keys/${id}`, publicKey: `ssh-ed25519 AAAAC3Nza${rid(12)} mango-machine:${id}`, password: input.password, lore: null },
        }
        hosts.push({
          host, incusVersion: null, os: 'Ubuntu 24.04.3 LTS', machineReady: false,
          instances: [{ name: instance, kind: 'container', status: 'running', image: 'Ubuntu 24.04.3 LTS', addr: '192.168.1.77', tsIp: null, cpus: 8, memory: '32GiB', createdAt: 0, installed: {} }],
        })
        return structuredClone(host)
      }

      case 'env_machine_setup': {
        const h = hostOf(args.hostId)
        const m = h.host.machine
        if (!m) throw new Error(`${h.host.name} is not a single machine.`)
        if ((args.components as EnvComponentId[]).includes('lore-server')) throw new Error('On a single machine, set the Lore server up from the machine\'s page: it asks where it listens and who may sign in.')
        const i = h.instances[0]!
        const ids = withRequired(['base', ...(args.components as EnvComponentId[])])
        await latency(150)
        const id = ctx.newPty()
        const user = h.host.ssh.includes('@') ? h.host.ssh.split('@')[0] : 'you'
        play(id, [
          [0, dim(`$ ssh ${h.host.ssh}  # your own account there, to set it up`)],
          ...(m.password ? [[300, `${h.host.ssh}'s password: ${dim('(simulated)')}`]] as Array<[number, string]> : []),
          [300, 'This needs root: sudo asks for your password below.'],
          [300, `[sudo] password for ${user}: ${dim('(simulated)')}`],
          ...installSteps(id, i, ids.slice(0, 1), args.versions),
          [300, head('Mango\'s key for this machine (it signs in as the agent user)')],
          [300, 'Added Mango\'s key for this machine to the agent user.'],
          [0, () => { h.machineReady = true }],
          ...installSteps(id, i, ids.slice(1), args.versions),
          [300, ok(`Done ${dim('(simulated: the browser preview installs nothing)')}`)],
        ])
        return id
      }

      case 'env_machine_lore': {
        const h = hostOf(args.hostId)
        if (!h.host.machine) throw new Error(`${h.host.name} is not a single machine.`)
        if (!args.admin && !h.machineReady) throw new Error(`${h.host.name} does not let Mango in as the agent user yet. Set the machine up first. (simulated)`)
        await latency(150)
        const id = ctx.newPty()
        const i = h.instances[0]!
        mockMachineLoreRun(ctx.emit, id, { ssh: h.host.ssh, password: h.host.machine.password, admin: !!args.admin, setup: args.lore }, args.action, args.email ?? null)
        if (args.action === 'setup') setTimeout(() => { i.installed['lore-server'] = '0.14.0' }, 1500)
        if (args.action === 'remove') setTimeout(() => { delete i.installed['lore-server'] }, 1500)
        return id
      }

      case 'env_machine_lore_save': {
        const h = hostOf(args.hostId)
        if (!h.host.machine) throw new Error(`${h.host.name} is not a single machine.`)
        await latency(60)
        h.host = { ...h.host, machine: { ...h.host.machine, lore: args.lore ? { ...args.lore } : null } }
        return structuredClone(h.host)
      }

      // The preview's own, for its Mango Server (mockServer.ts): an entry taken from there, reachable at once.
      case 'env_mock_take': {
        const host = args.host as EnvHost
        const at = hosts.findIndex(h => h.host.id === host.id)
        if (at >= 0) hosts[at]!.host = host
        else {
          hosts.push({
            host, incusVersion: host.machine ? null : '6.0.4', os: 'Ubuntu 24.04.3 LTS', machineReady: true,
            instances: [{ name: host.machine?.instance ?? 'dev', kind: 'container', status: 'running', image: 'Ubuntu 24.04.3 LTS', addr: '10.77.0.5', tsIp: null, cpus: 8, memory: '16GiB', createdAt: 0, installed: all(['base', 'node', 'claude', 'gh']) }],
          })
        }
        return structuredClone(host)
      }

      case 'env_host_remove': {
        await latency(60)
        const at = hosts.findIndex(h => h.host.id === args.id)
        if (at >= 0) hosts.splice(at, 1)
        return
      }

      case 'env_ping': {
        const h = hostOf(args.hostId)
        await latency(200)
        const d = h.host.direct
        if (d) return !revoked.has(d.shareId) && h.instances[0]!.status === 'running'
        if (h.host.machine) return !!h.machineReady && !unreachable(h.host)
        return !unreachable(h.host)
      }

      case 'env_probe': {
        const h = hostOf(args.hostId)
        await latency(650)
        const d = h.host.direct
        if (d) {
          // Straight into the environment, as its agent user, with the key from the link.
          const i = h.instances[0]!
          const where = `${h.host.ssh} port ${h.host.port ?? 22}`
          const fail = (error: string): EnvProbe => ({
            ok: false, reachable: false, incus: null, incusVersion: null, os: null, canSetup: false, setupNote: null, remotes: [], error,
          })
          if (revoked.has(d.shareId) || (d.expiresAt && d.expiresAt <= Date.now())) return fail(`${h.host.ssh}: Permission denied (publickey). (simulated)`)
          if (i.status !== 'running') return fail(`ssh: connect to host ${where}: Connection refused (simulated)`)
          return { ok: true, reachable: true, incus: null, incusVersion: null, os: h.os, canSetup: false, setupNote: null, remotes: [], error: null }
        }
        if (h.host.machine) {
          // As the agent user, with Mango's key for the machine: it lets Mango in once set up.
          const fail = (error: string): EnvProbe => ({
            ok: false, reachable: false, incus: null, incusVersion: null, os: null, canSetup: false, setupNote: null, remotes: [], error,
          })
          const where = h.host.ssh.replace(/^[^@]*@/, '')
          if (unreachable(h.host)) return fail(`Could not reach ${h.host.name} at ${where} port ${h.host.port ?? 22}. (simulated)`)
          if (!h.machineReady) return fail(`${h.host.name} does not let Mango in as the agent user yet. Set the machine up: it adds the agent user and Mango's key for it.\nagent@${where}: Permission denied (publickey). (simulated)`)
          return { ok: true, reachable: true, incus: null, incusVersion: null, os: h.os, canSetup: false, setupNote: null, remotes: [], error: null }
        }
        if (unreachable(h.host)) {
          const where = h.host.ssh.replace(/^[^@]*@/, '')
          return {
            ok: false, reachable: false, incus: null, incusVersion: null, os: null, canSetup: false, setupNote: null, remotes: [],
            error: `ssh: connect to host ${where} port ${h.host.port ?? 22}: Connection timed out (simulated)`,
          } satisfies EnvProbe
        }
        if (!h.incusVersion) {
          return {
            ok: false, reachable: true, incus: 'missing', incusVersion: null, os: h.os, canSetup: true, setupNote: null,
            remotes: [], error: null,
          } satisfies EnvProbe
        }
        return {
          ok: true, reachable: true, incus: 'ready', incusVersion: h.incusVersion, os: h.os, canSetup: true, setupNote: null,
          remotes: ['local', 'images'], error: null,
        } satisfies EnvProbe
      }

      case 'env_server_shell': {
        const h = hostOf(args.hostId)
        if (h.host.direct) throw new Error('A shared environment has no server of yours to open a shell on.')
        if (h.host.machine) throw new Error(`${h.host.name} is a single machine without Incus, so Mango can't open a shell on its server.`)
        if (unreachable(h.host)) throw new Error(`Could not reach ${h.host.name} over SSH: connection timed out (simulated).`)
        await latency(200)
        const user = h.host.ssh.includes('@') ? h.host.ssh.replace(/@.*/, '') : 'ubuntu'
        return ctx.openShell({
          cwd: `/home/${user}`,
          label: h.host.ssh,
          banner: dim(`Simulated shell on ${h.host.name} (${h.host.ssh}), where Incus runs. Inside the Mango app this is a real login shell on the server.`),
        })
      }

      case 'env_server_setup': {
        const h = hostOf(args.hostId)
        if (h.host.direct) throw new Error('A shared environment has no server of yours to set up.')
        if (h.host.machine) throw new Error(`${h.host.name} is a single machine without Incus, so Mango can't set up the server of this environment.`)
        if (unreachable(h.host)) throw new Error(`Could not reach ${h.host.name} over SSH: connection timed out (simulated).`)
        await latency(150)
        const id = ctx.newPty()
        const fresh = !h.incusVersion
        play(id, [
          [0, dim(`$ ssh ${h.host.ssh} sh -s  # Mango's Incus setup`)],
          [300, `==> ${h.os}`],
          ...(fresh
            ? [
                [500, '==> Adding the Incus package repository (Zabbly, stable)'],
                [900, '==> Installing Incus'],
                [1600, 'Setting up incus (1:6.18-ubuntu24.04-202611080412) ...'],
                [700, '==> Initialising Incus'],
                [600, `==> Letting ${h.host.ssh.replace(/@.*/, '')} use Incus`],
              ] as Array<[number, string]>
            : [
                [600, '==> Updating Incus (6.18)'],
                [1200, 'incus is already the newest version (1:6.18-ubuntu24.04-202611080412).'],
                [300, '==> Incus is already initialised (storage pool default)'],
              ] as Array<[number, string]>),
          [400, ok(`Incus 6.18 is ready ${dim('(simulated: the browser preview installs nothing)')}`)],
        ])
        setTimeout(() => { h.incusVersion = '6.18' }, fresh ? 4300 : 2200) // before the terminal exits, so the re-check sees it
        return id
      }

      case 'env_instances': {
        const h = hostOf(args.hostId)
        await latency(450)
        if (h.host.direct) return h.instances.map(view)
        if (h.host.machine) {
          if (!h.machineReady) throw new Error(`${h.host.name} does not let Mango in as the agent user yet. (simulated)`)
          return h.instances.map(view)
        }
        if (unreachable(h.host)) throw new Error(`Could not reach ${h.host.name} over SSH: connection timed out (simulated).`)
        if (!h.incusVersion) throw new Error(`Incus is not installed on ${h.host.name} yet.`)
        return h.instances.map(view)
      }

      case 'env_instance_action': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error(`${i.name} is shared with you: only its owner can start, stop or delete it.`)
        const action = args.action as EnvInstanceAction
        if (action === 'delete') {
          await latency(900)
          h.instances = h.instances.filter(x => x !== i)
          return
        }
        if (action === 'start' && i.status === 'running') return
        if (action === 'stop' && i.status === 'stopped') return
        const settled = action === 'stop' ? 'stopped' : 'running'
        i.status = action === 'stop' ? 'stopping' : 'starting'
        await latency(action === 'restart' ? 1300 : i.kind === 'vm' ? 1600 : 900)
        i.status = settled
        return
      }

      case 'env_rename': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner can rename this environment.')
        const name = String(args.newName ?? '').trim()
        if (!/^[a-z][a-z0-9-]{0,62}$/i.test(name) || name.endsWith('-')) {
          throw new Error(`"${name}" can't be an instance name. Use a letter, then letters, digits and dashes (up to 63).`)
        }
        if (name === i.name) return null
        if (h.instances.some(x => x.name === name)) throw new Error(`${h.host.name} already has an instance called ${name}.`)
        const wasRunning = i.status === 'running'
        if (wasRunning) { i.status = 'stopping'; await latency(700) }
        i.status = 'stopped'
        await latency(400)
        const signed = mockSignIns.get(instanceKeyOf(args.hostId, args.instance))
        i.name = name
        if (signed) mockSignIns.set(instanceKeyOf(args.hostId, name), signed)
        if (wasRunning) { i.status = 'starting'; await latency(800); i.status = 'running' }
        return null
      }

      case 'env_resize': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner can resize this environment.')
        const input = args.input as { cpus: number | null; memoryGib: number | null; diskGib: number | null }
        if (input.cpus == null && input.memoryGib == null && input.diskGib == null) throw new Error('Nothing to change.')
        if (input.cpus != null && (input.cpus < 1 || input.cpus > 64)) throw new Error('Pick 1 to 64 CPUs.')
        if (input.memoryGib != null && (input.memoryGib < 1 || input.memoryGib > 512)) throw new Error('Pick 1 to 512 GiB of memory.')
        if (input.diskGib != null && (input.diskGib < 4 || input.diskGib > 2048)) throw new Error('Pick 4 to 2048 GiB of disk.')
        const current = parseInt(i.disk ?? '', 10)
        if (input.diskGib != null && current && input.diskGib < current) {
          throw new Error(`Could not change the disk size of ${i.name}: a disk can only grow.`)
        }
        await latency(700)
        if (input.cpus != null) i.cpus = input.cpus
        if (input.memoryGib != null) i.memory = `${input.memoryGib}GiB`
        if (input.diskGib != null) i.disk = `${input.diskGib}GiB`
        return input.diskGib != null && i.kind === 'vm' ? "The VM's file system grows to the new disk size when it next starts." : null
      }

      case 'env_components': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        await latency(600)
        mustRun(h, i)
        // The GPU desktop and Unity are a single machine's (MACHINE_ONLY): other environments never list them.
        return CATALOG.filter(c => !MACHINE_ONLY.includes(c.id) || h.host.machine).map(c => ({
          id: c.id, name: c.name, description: c.description, requires: [...c.requires], versioned: !!c.versioned,
          installed: !!i.installed[c.id], version: i.installed[c.id] ?? null,
          running: c.id === 'lore-server' && i.installed[c.id] ? i.status === 'running' : null,
          editors: c.id === 'unity' && i.installed.unity ? [...(i.unityEditors ?? [])] : [],
          signIns: !i.installed[c.id] ? null
            : c.id === 'tailscale' ? (i.tsIp ? [{ host: null, account: i.tsIp }] : [])
              : c.id === 'gh' || c.id === 'glab'
                ? [...(mockSignIns.get(instanceKeyOf(args.hostId, args.instance)) ?? [])].filter(s => s.startsWith(`${c.id}:`)).map(s => ({ host: s.slice(c.id.length + 1), account: 'ada' }))
                : null,
        })) satisfies EnvComponent[]
      }

      case 'env_lore_server': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        await latency(500)
        mustRun(h, i)
        return loreView(h, i)
      }

      case 'env_lore_publish': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner can publish this environment\'s Lore server.')
        await latency(900)
        mustRun(h, i)
        checkPublish(h, i, args.address, args.port)
        const a = String(args.address).trim()
        i.lorePublished = { address: a.includes(':') && !a.startsWith('[') ? `[${a}]` : a, port: args.port }
        return loreView(h, i)
      }

      case 'env_lore_auth': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner can change this environment\'s Lore server.')
        mustRun(h, i)
        if (args.action === 'setup' && !i.lorePublished) throw new Error('Publish the Lore server first: the sign-in is for the address it is published at.')
        await latency(150)
        const id = ctx.newPty()
        play(id, [[0, dim(`$ ssh ${h.host.ssh} incus exec ${i.name} -- mango-lore-auth ${args.action}`)], ...loreAuthSteps(id, i, args.action, args.signIn ?? null, args.email ?? null)])
        return id
      }

      case 'env_lore_unpublish': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner can change this environment\'s Lore server.')
        await latency(600)
        i.lorePublished = null
        return loreView(h, i)
      }

      case 'env_host_addresses': {
        const h = hostOf(args.hostId)
        if (h.host.direct) throw new Error('Only the owner can publish ports on this server.')
        await latency(400)
        return { addresses: structuredClone(h.addresses ?? []), note: null } satisfies EnvHostAddresses
      }

      case 'env_versions':
        await latency(500)
        return mockVersions(args.component as EnvComponentId)

      case 'env_create': {
        const input = args.input as EnvCreateInput
        const h = hostOf(input.hostId)
        if (h.host.direct) throw new Error('A shared environment has no server to create environments on.')
        const name = input.name.trim()
        if (!/^[a-z][a-z0-9-]{0,62}$/.test(name) || name.endsWith('-')) {
          throw new Error('Instance names start with a letter and use lower-case letters, digits and "-" (at most 63).')
        }
        if (h.instances.some(x => x.name === name)) throw new Error(`${h.host.name} already has an instance called "${name}".`)
        await latency(150)
        const id = ctx.newPty()
        const vm = input.kind === 'vm'
        const image = vm ? `${input.image}/cloud` : input.image
        const flags = [
          vm ? '--vm' : '',
          input.cpus ? `-c limits.cpu=${input.cpus}` : '',
          input.memoryGib ? `-c limits.memory=${input.memoryGib}GiB` : '',
          input.diskGib ? `-d root,size=${input.diskGib}GiB` : '',
        ].filter(Boolean).join(' ')
        const inst: MockInstance = {
          name, kind: input.kind, status: 'starting',
          image: `${IMAGE_NAMES[input.image] ?? input.image}${vm ? ' cloud' : ''} (20261114_07:42)`,
          addr: `10.88.0.${50 + Math.floor(Math.random() * 150)}`, tsIp: null,
          cpus: input.cpus, memory: input.memoryGib ? `${input.memoryGib}GiB` : null, disk: input.diskGib ? `${input.diskGib}GiB` : null, createdAt: Date.now(), installed: {},
        }
        const ids = withRequired(input.components)
        const only = CATALOG.find(c => MACHINE_ONLY.includes(c.id) && ids.includes(c.id))
        if (only) throw new Error(`${only.name} installs on a single machine only (it uses the machine's own screen), not in an Incus or shared environment.`)
        const pub = input.lorePublish ?? null
        if (pub) {
          if (!ids.includes('lore-server')) throw new Error('Only a Lore server can be published: pick the Lore server component too.')
          checkPublish(h, null, pub.address, pub.port)
        }
        play(id, [
          [0, dim(`$ incus launch ${image} ${name}${flags ? ` ${flags}` : ''}`)],
          [500, `Launching ${name}`],
          [700, () => { h.instances.push(inst); out(id, 'Retrieving image: Unpack: 100% (4.41GB/s)') }],
          [vm ? 1800 : 900, `Starting ${name}`],
          [700, () => { inst.status = 'running'; out(id, `Waiting for the network… ${inst.addr}`) }],
          ...installSteps(id, inst, ids, input.versions),
          ...(pub ? publishSteps(id, h, inst, pub.address, pub.port) : []),
          [300, ok(`${name} is ready ${dim('(simulated: the browser preview creates nothing)')}`)],
        ])
        return id
      }

      case 'env_install': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        const ids = withRequired(args.components as EnvComponentId[])
        if (!ids.length) throw new Error('Pick something to install.')
        // What the backend refuses (install_plan_with): a machine's own screen elsewhere, both desktops, a bad Editor.
        const only = CATALOG.find(c => MACHINE_ONLY.includes(c.id) && ids.includes(c.id))
        if (only && !h.host.machine) throw new Error(`${only.name} installs on a single machine only (it uses the machine's own screen), not in an Incus or shared environment.`)
        if (ids.includes('gpu-desktop') && ids.includes('desktop')) throw new Error('Pick either Desktop or GPU desktop: they use the same ports.')
        const unity = (args.unity ?? null) as EnvUnityEditor | null
        if (unity) {
          if (!validUnityVersion(unity.version)) throw new Error(`"${unity.version}" is not a Unity Editor version. They look like 6000.0.23f1.`)
          if (!validUnityChangeset(unity.changeset)) throw new Error(`"${unity.changeset}" is not a Unity changeset. It is the 12 characters in brackets after the version, such as 1c4764c07fb4.`)
          const bad = unity.modules.find(m => !validUnityModule(m))
          if (bad !== undefined) throw new Error(`Mango doesn't offer a Unity module called "${bad}".`)
        }
        await latency(150)
        const id = ctx.newPty()
        play(id, [
          [0, dim(`$ incus exec ${i.name} -- mango-install ${ids.join(' ')}`)],
          ...installSteps(id, i, ids, args.versions, ids.includes('unity') ? unity : null),
          [300, ok(`Done ${dim('(simulated: the browser preview installs nothing)')}`)],
        ])
        return id
      }

      case 'env_shell': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        await latency(250)
        return ctx.openShell({
          cwd: args.cwd || AGENT_HOME,
          label: `agent@${i.name}`,
          banner: dim(`Simulated shell in ${i.name} on ${h.host.name}. Inside the Mango app this is a real login shell in the instance.`),
        })
      }

      case 'env_login': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        const tool = args.tool as EnvLoginTool
        const needs = (tool === 'opencode-go' ? 'opencode' : tool) as EnvComponentId
        if (!i.installed[needs]) {
          const c = CATALOG.find(x => x.id === needs)
          throw new Error(`${c?.name ?? tool} is not installed in ${i.name}. Install it first.`)
        }
        // Only glab and lore take a server, checked like the backend's `valid_gitlab_host` / `parse_server_url`.
        const server = tool === 'glab' ? (args.host ? normalizeHost(String(args.host)) : GITLAB_COM) : null
        if (tool === 'glab' && !server) throw new Error(`"${args.host}" is not a GitLab server name. Type it like gitlab.example.com.`)
        const loreUrl = tool === 'lore' ? normalizeLoreServer(String(args.host ?? '')) : null
        if (tool === 'lore' && !loreUrl) throw new Error(`"${args.host ?? ''}" is not a Lore server address. Use lore://host or lores://host[:port].`)
        await latency(200)
        const id = ctx.newPty()
        const code = `${rid(4)}-${rid(4)}`.toUpperCase()
        const lines: Record<EnvLoginTool, Array<[number, string | (() => void)]>> = {
          claude: [
            [0, dim('$ claude auth login')],
            [600, 'Browser didn\'t open? Use the url below to sign in:'],
            [200, `https://claude.ai/oauth/authorize?code=true&client_id=${rid(12)}&state=${rid(10)}`],
            [300, 'Paste code here if prompted > '],
            [0, ASK],
            [900, ok(`Signed in as you@example.com ${dim('(simulated)')}`)],
          ],
          codex: [
            [0, dim('$ codex login --device-auth')],
            [600, 'Open https://auth.openai.com/codex/device and enter this code:'],
            [200, `  \x1b[1m${code}\x1b[0m`],
            [6000, ok(`Signed in with ChatGPT ${dim('(simulated)')}`)],
          ],
          opencode: [
            [0, dim('$ opencode auth login --standalone')],
            [600, '◆  Select integration  ● OpenCode Go  ○ OpenCode  ○ Anthropic  …'],
            [2400, ok(`Credentials saved ${dim('(simulated)')}`)],
          ],
          'opencode-go': [
            [0, dim('$ opencode auth login opencode-go --standalone')],
            [600, '◇  Enter your OpenCode Go API key  ****************'],
            [2400, ok(`Credentials saved ${dim('(simulated)')}`)],
          ],
          gh: [
            [0, dim('$ gh auth login --web --git-protocol https')],
            [500, `! First copy your one-time code: ${code}`],
            [200, 'Open this URL to continue in your web browser: https://github.com/login/device'],
            [6000, ok('Authentication complete.')],
            [300, ok(`Logged in as you ${dim('(simulated)')}`)],
          ],
          glab: server === GITLAB_COM
            ? [
                [0, dim('$ glab auth login --hostname gitlab.com --device --git-protocol https --setup-git-credential-helper')],
                [500, `First copy your one-time code: ${rid(8).toUpperCase()}`],
                [200, 'Then open this URL on any device to authorize: https://gitlab.com/oauth/device'],
                [200, 'Waiting for authorization...'],
                [6000, ok('Configured Git to authenticate with glab for gitlab.com.')],
                [300, ok(`Logged in as you ${dim('(simulated)')}`)],
              ]
            : [
                [0, `Signing in to ${server}. Choose Token and paste a personal access token with the api and write_repository scopes.`],
                [400, dim(`$ glab auth login --hostname ${server} --git-protocol https --setup-git-credential-helper`)],
                [300, '? How would you like to sign in?  > Token   Web   Device'],
                [400, 'The minimum required scopes are \'api\' and \'write_repository\'.'],
                [100, `Generate a personal access token at https://${server}/-/user_settings/personal_access_tokens?scopes=api,write_repository`],
                [300, 'Paste your authentication token: ********'],
                [2600, () => {
                  // Like the backend, a self-managed server signed in to joins the list Mango knows.
                  mockGitlabHostsSave([...mockGitlabHosts(), server!])
                  out(id, ok(`Configured Git to authenticate with glab for ${server}.`))
                  out(id, ok(`Logged in as you ${dim('(simulated)')}`))
                }],
              ],
          lore: [
            [0, dim(`$ lore login --no-browser ${loreUrl}`)],
            [500, `Login at: https://lore.example.com/login?session=${rid(12)}`],
            [100, `Code: ${code}`],
            [200, 'Waiting for approval...'],
            [6000, ok('Authentication successful')],
            [200, ok('Logged in as you (simulated)')],
          ],
          // Like the backend, a node already on the tailnet is left as it is.
          tailscale: i.tsIp ? [
            [300, `Already on the tailnet as ${i.tsIp}. Its Tailscale settings are left as they are. ${dim('(simulated)')}`],
          ] : [
            [0, dim(`$ sudo tailscale up --ssh${h.host.tailscale?.tags.length ? ` --advertise-tags=${h.host.tailscale.tags.join(',')}` : ''}`)],
            [700, 'To authenticate, visit:'],
            [200, `\thttps://login.tailscale.com/a/${rid(12)}`],
            [6000, () => {
              i.tsIp = `100.${64 + Math.floor(Math.random() * 60)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`
              out(id, ok(`Success. ${i.name} is on the tailnet at ${i.tsIp} ${dim('(simulated)')}`))
            }],
          ],
        }
        // Signed in once the script got to its end: what `env_agent_auth` and `env_components` report from then on.
        play(id, [...lines[tool], [0, () => {
          const signed = mockSignIns.get(instanceKeyOf(args.hostId, args.instance)) ?? new Set<string>()
          signed.add(tool === 'opencode' ? 'opencode:Anthropic' : tool === 'gh' ? 'gh:github.com' : tool === 'glab' ? `glab:${server}` : tool)
          mockSignIns.set(instanceKeyOf(args.hostId, args.instance), signed)
        }]])
        return id
      }

      case 'env_agent_auth': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        await latency(500)
        mustRun(h, i)
        const signed = mockSignIns.get(instanceKeyOf(args.hostId, args.instance)) ?? new Set<string>()
        const blank = { account: null, plan: null, organization: null, method: null, detail: null, opencodeGo: false }
        return (['claude', 'codex', 'opencode'] as const).map((agent) => {
          const installed = !!i.installed[agent]
          if (!installed) return { ...blank, agent, installed, loggedIn: false }
          if (agent === 'opencode') {
            const providers = [...(signed.has('opencode-go') ? ['OpenCode Go'] : []), ...(signed.has('opencode:Anthropic') ? ['Anthropic'] : [])]
            const account = providers.length ? providers.join(', ') : 'Free models only'
            return { ...blank, agent, installed, loggedIn: true, method: 'opencode', account, detail: account, opencodeGo: signed.has('opencode-go') }
          }
          const on = signed.has(agent)
          return on
            ? { ...blank, agent, installed, loggedIn: true, account: agent === 'claude' ? 'you@example.com' : null, method: agent === 'claude' ? 'claude.ai' : 'ChatGPT' }
            : { ...blank, agent, installed, loggedIn: false, detail: 'Not logged in' }
        })
      }

      case 'env_prepare_dir': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        const dir = resolveDir(args.dir)
        if (dir === '/') throw new Error('Pick a folder below /.')
        await latency(args.cloneUrl ? 1800 : 300)
        const t = treeOf(h.host.id, i)
        if (args.cloneUrl) {
          const url = String(args.cloneUrl)
          if (/^lore:\/\//i.test(url)) {
            // No environment in the preview has the Lore component yet.
            throw new Error('The Lore CLI isn\'t installed in this environment. Add the Lore component to it (Settings > Environments, the environment\'s components), then try again.')
          }
          if (!/^(https:\/\/|git@|ssh:\/\/)/.test(url)) {
            throw new Error(`git clone failed: "${url}" is not a repository URL Mango can clone`)
          }
          if (/private|secret/i.test(url)) {
            throw new Error('git clone failed: could not read Username for \'https://github.com\': terminal prompts disabled')
          }
          if (t.has(dir) && (t.get(dir) || children(t, dir).length)) {
            throw new Error(`git clone failed: destination path '${dir.slice(dir.lastIndexOf('/') + 1)}' already exists and is not an empty directory`)
          }
          mkdirs(t, dir)
          t.set(dir, true)
          for (const sub of ['src', 'tests', '.github']) t.set(`${dir}/${sub}`, false)
          return dir
        }
        if (args.lore) {
          throw new Error('The Lore CLI isn\'t installed in this environment. Add the Lore component to it (Settings > Environments, the environment\'s components), then try again.')
        }
        mkdirs(t, dir)
        if (args.gitInit) t.set(dir, true)
        return dir
      }

      case 'env_list_dir': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        const dir = resolveDir(args.dir)
        await latency(160)
        const t = treeOf(h.host.id, i)
        if (dir !== '/' && !t.has(dir)) throw new Error(`There is no folder ${dir} in ${i.name}`)
        const entries = children(t, dir)
          .map(path => ({ name: path.slice(path.lastIndexOf('/') + 1), path, isGit: t.get(path) === true }))
          .filter(e => !e.name.startsWith('.'))
          .sort((a, b) => a.name.localeCompare(b.name))
        return { dir, parent: parentOf(dir), entries, truncated: false } satisfies EnvDirListing
      }

      case 'env_desktop_open': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        if (!i.installed.desktop) throw new Error(`${i.name} has no desktop yet. Install Desktop first.`)
        await latency(900)
        return { url: desktopPage(i.name, h.host.name) } satisfies EnvDesktop
      }

      case 'env_desktop_close':
        await latency(60)
        return

      /* ---- sharing ---- */

      case 'env_shares': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner of an environment can share it.')
        await latency(350)
        mustRun(h, i)
        return structuredClone(i.shares ?? []).sort((a, b) => b.createdAt - a.createdAt)
      }

      case 'env_share_create': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        if (h.host.direct) throw new Error('Only the owner of an environment can share it.')
        mustRun(h, i)
        const label = String(args.label ?? '').trim()
        if (!label) throw new Error('Say who the link is for, so you know whose access to revoke later.')
        if (label.length > 60) throw new Error('Keep who it is for under 60 characters.')
        const via = args.via as EnvShareVia
        if (via === 'tailscale' && !i.tsIp) throw new Error(`Install Tailscale on ${i.name} and sign it in first.`)
        const machine = !!h.host.machine
        // Like the backend: Tailscale SSH takes port 22 on the tailnet address until the SSH server also listens on 22022.
        if (machine && via === 'tailscale' && !i.tailnetPort) {
          if (!args.tailnetPort) {
            await latency(500)
            throw new Error(`Tailscale SSH answers port 22 on the tailnet address of ${h.host.name}, so a link there would not reach its SSH server. Mango can have that SSH server also listen on port 22022 (Tailscale SSH stays on), or share it over the network instead.`)
          }
          i.tailnetPort = true
        }
        if (!machine && !i.installed.base) throw new Error(`${i.name} has no agent user yet. Install the Base system component first.`)
        // The first share sets up the environment's own SSH server: slow, once. A machine's answers already.
        await latency(machine ? 700 : i.sshd ? 900 : 4200)
        i.sshd = true
        const shares = (i.shares ??= [])
        const host = via === 'public' ? (h.host.publicAddress || h.host.ssh.replace(/^[^@]*@/, '')) : i.tsIp!
        // Public shares of one instance share its forwarded port (22100–22999); Tailscale ones use 22022.
        // A machine's are its own SSH server's port.
        const taken = h.instances.flatMap(x => x.shares ?? []).filter(s => s.via === 'public').map(s => Number(s.endpoint.split(':').pop()))
        const own = shares.find(s => s.via === 'public')
        const port = machine ? (via === 'tailscale' ? 22022 : h.host.port ?? 22) : via === 'tailscale' ? 22022 : own ? Number(own.endpoint.split(':').pop()) : Math.max(22100, ...taken) + 1
        const days = args.expiresInDays as number | null
        const created = Date.now()
        const share: EnvShare = {
          id: `sh-${rid()}`, label, via, endpoint: `${host}:${port}`, createdAt: created,
          expiresAt: days ? created + days * DAY : null,
        }
        shares.unshift(share)
        const token: ShareToken = {
          v: 1, id: share.id, n: i.name, f: sharedFrom(h, i), h: host, p: port, u: 'agent',
          k: fakeKey(32), hk: `AAAAC3NzaC1lZDI1NTE5AAAAI${fakeKey(24)}`, e: share.expiresAt ? Math.floor(share.expiresAt / 1000) : 0,
        }
        // What the owner may still need to do, the way the backend words it.
        const note = machine && via === 'public'
          ? `People connect to ${host} port ${port}, the SSH server of ${h.host.name}. That address is on a private network: only devices on it (or on a VPN into it) reach it. For anyone else, set the public address other people reach ${h.host.name} at in its settings, or share it over Tailscale.`
          : via === 'public'
            ? `If a firewall guards ${h.host.name}, open TCP port ${port} there. ufw is active on it: sudo ufw allow ${port}/tcp`
            : `Only devices your tailnet's access rules let reach ${host} can use this link.`
        return { share: structuredClone(share), url: `${JOIN_PREFIX}${b64url(JSON.stringify(token))}`, note } satisfies EnvShareLink
      }

      case 'env_share_revoke': {
        const { h, i } = instanceOf(args.hostId, args.instance)
        mustRun(h, i)
        await latency(500)
        i.shares = (i.shares ?? []).filter(s => s.id !== args.shareId)
        revoked.add(String(args.shareId))
        return
      }

      case 'env_join_preview': {
        await latency(120)
        const t = readLink(args.link)
        return {
          instance: t.n,
          sharedFrom: t.f,
          endpoint: `${t.h}:${t.p}`,
          expiresAt: t.e ? t.e * 1000 : null,
          alreadyJoined: hosts.some(x => x.host.direct?.shareId === t.id),
        } satisfies EnvJoinPreview
      }

      case 'env_join': {
        const t = readLink(args.link)
        if (t.e && t.e * 1000 <= Date.now()) throw new Error('Access through this link has ended. Ask for a new one.')
        await latency(400)
        const name = String(args.name ?? '').trim() || t.n
        const existing = hosts.find(x => x.host.direct?.shareId === t.id)
        // A link from one of the preview's own servers leads into that very instance (installs show on both sides).
        const [ownerName, instName] = t.f.split('/')
        const owner = hosts.find(x => !x.host.direct && x.host.name === ownerName)?.instances.find(x => x.name === instName)
        const inst: MockInstance = owner ?? {
          name: t.n, kind: 'container', status: 'running', image: 'Ubuntu noble amd64 (20261101_07:42)',
          addr: `10.60.0.${10 + Math.floor(Math.random() * 200)}`, tsIp: null, cpus: null, memory: null, createdAt: Date.now() - 4 * DAY,
          installed: all(['base', 'claude']),
        }
        const host: EnvHost = {
          id: existing?.host.id ?? `h-${rid()}`, name, ssh: `${t.u}@${t.h}`, port: t.p, identityFile: null, incusRemote: null, tailscale: null,
          direct: { instance: t.n, hostKey: t.hk, sharedFrom: t.f, shareId: t.id, expiresAt: t.e ? t.e * 1000 : null },
        }
        if (existing) {
          existing.host = host
          existing.instances = [inst]
        } else {
          hosts.push({ host, instances: [inst], incusVersion: null, os: 'Ubuntu 24.04.3 LTS' })
        }
        return structuredClone(host)
      }
    }
    throw new Error(`mock: unknown command ${cmd}`)
  }

  return Object.assign(call, { ptyKill, ptyInput })
}
