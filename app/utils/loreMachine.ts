/**
 * A single machine in Environments (`env_machine_add`) and the Lore server on it (`env_machine_lore`):
 * the SSH destination checked as the backend does (`valid_ssh_dest` in crates/mango-envs/src/lib.rs), the
 * machine's environment name (`instance_name` in crates/mango-envs/src/machine.rs: keep them in step), and
 * the address clients use. Plain TypeScript, no Vue: tested in tests/loreMachine.test.ts.
 */
import { ALL_V4, ALL_V6, LORE_PORT } from './lorePublish.ts'

/** `host`, `user@host` or an alias from ~/.ssh/config; never an option. */
export function validSshDest(raw: string): boolean {
  const s = raw.trim()
  return s.length > 0 && s.length <= 255 && !s.startsWith('-') && /^[A-Za-z0-9._@%+:-]+$/.test(s)
}

/** The host part of an SSH destination: `me@build.lan` -> `build.lan`. */
export function machineHost(ssh: string): string {
  const s = ssh.trim()
  return s.slice(s.lastIndexOf('@') + 1)
}

/** Listening on every address (so clients use the machine's name instead). */
export function listensEverywhere(address: string): boolean {
  const a = address.trim().replace(/^\[(.*)\]$/, '$1')
  return a === ALL_V4 || a === ALL_V6
}

/** `lore://host[:port]`: IPv6 in brackets, Lore's own port left out (as the backend's `lore_url`). */
export function loreUrl(host: string, port: number): string {
  const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return port === LORE_PORT ? `lore://${h}` : `lore://${h}:${port}`
}

/**
 * What clients connect to: the address it listens at, or the machine's SSH host when it listens
 * on all of them (the user can change it: an SSH alias is not a name others can look up).
 */
export function clientUrl(m: { ssh: string; address: string; listenPort: number }): string {
  const host = listensEverywhere(m.address) ? machineHost(m.ssh) : m.address.trim().replace(/^\[(.*)\]$/, '$1')
  return loreUrl(host, m.listenPort)
}

/**
 * The environment name a machine called `name` gets: letters, digits and dashes, starting with a letter,
 * e.g. "Build box" -> "build-box", "10.0.0.4" -> "machine-10-0-0-4". As the backend's `instance_name`.
 */
export function machineInstanceName(name: string): string {
  let s = ''
  for (const c of name.trim().toLowerCase()) {
    if (/[a-z0-9]/.test(c)) s += c
    else if (!s.endsWith('-')) s += '-'
  }
  s = s.replace(/^-+|-+$/g, '')
  if (!/^[a-z]/.test(s)) s = s ? `machine-${s}` : 'machine'
  s = s.slice(0, 63).replace(/-+$/, '')
  return /^[a-z][a-z0-9-]*$/.test(s) ? s : 'machine'
}
