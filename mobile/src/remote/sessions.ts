import type { CliAgentId } from '~/types/chat'

export type Setup =
  | { agent: CliAgentId; action: 'install' | 'login' }
  /** Lore's own sign-in, for the server at `lore`. */
  | { lore: string; action: 'login' }

// Same vendor installers as the desktop environment recipes. No command text from a route or chat.
const install = {
  claude: 'curl -fsSL https://claude.ai/install.sh | bash',
  codex: 'curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh',
  opencode: 'curl -fsSL https://opencode.ai/v2/install | bash -s -- --no-modify-path && mkdir -p ~/.local/bin && ln -sf ~/.opencode/bin/opencode ~/.local/bin/opencode',
}
export const loginArgs = { claude: ['claude', 'auth', 'login'], codex: ['codex', 'login', '--device-auth'], opencode: ['opencode', 'auth', 'login'] }

/** Only open the vendor's HTTPS sign-in page, explicitly tapped by the person. */
export function loginPage(setup: Setup | undefined, output: string): string | undefined {
  if (setup?.action !== 'login' || !('agent' in setup)) return
  const lines = output.split('\n').map(l => l.trim())
  if (setup.agent === 'codex') return lines.find(l => l === 'https://auth.openai.com/codex/device')
  if (setup.agent === 'claude') return lines.find(l => /^https:\/\/(?:claude\.ai|console\.anthropic\.com)\/oauth\/authorize\?\S+$/.test(l))
}

const LORE_LOGIN = 'command -v lore >/dev/null 2>&1 || { echo "The Lore CLI is not installed in this environment. Install it from the environment\'s components first."; exit 1; }; exec lore login --no-browser "$1"'

/**
 * A Lore server's address as a person types it, `lore://` optional: `lore://host[:port]` or `lores://…` (ported from
 * `parse_server_url` in crates/mango-envs/src/lore_url.rs). Throws for anything else.
 */
export function loreServer(typed: string): string {
  const m = /^(?:(lores?):\/\/)?([a-z0-9.-]+|\[[0-9a-f:.]+\])(?::(\d{1,5}))?\/?$/i.exec(typed.trim())
  const scheme = (m?.[1] ?? 'lore').toLowerCase()
  const host = m?.[2]?.toLowerCase() ?? ''
  const name = host.startsWith('[')
    ? host.includes(':')
    : host.length <= 253 && host.split('.').every(l => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
  const port = m?.[3] ? Number(m[3]) : null
  if (!m || !name || (port !== null && (port < 1 || port > 65535))) throw new Error('That is not a Lore server address. Use one like lores://lore.example.com:41337.')
  return `${scheme}://${host}${port === null || port === (scheme === 'lores' ? 443 : 41337) ? '' : `:${port}`}`
}

export function sessionArgs(setup?: Setup) {
  let args = ['bash', '--noprofile', '--norc', '-i']
  if (setup && 'lore' in setup) {
    // No browser there: the CLI prints its page and the code (the desktop's `login_line`). The address is checked and an argument of its own.
    args = ['bash', '-c', LORE_LOGIN, 'mango-lore', loreServer(setup.lore)]
  } else if (setup) {
    if (!Object.hasOwn(loginArgs, setup.agent)) throw new Error('Unsupported CLI')
    args = setup.action === 'install' ? ['bash', '-o', 'pipefail', '-c', install[setup.agent]] : loginArgs[setup.agent]
  }
  return ['python3', '-I', '-u', '-c', PTY, ...args]
}

// Frame output chunks as JSON lines so prompts without a newline reach the native line reader.
// A lost SSH channel closes the master and signals the active foreground group.
const PTY = String.raw`
import os, pty, sys, json, select, codecs, signal, time
pid, master = pty.fork()
if pid == 0:
    os.environ.update(TERM="dumb", HISTFILE="/dev/null", PS1="$ ", COLUMNS="44", LINES="24")
    os.execvp(sys.argv[1], sys.argv[1:])
decode = codecs.getincrementaldecoder("utf-8")("replace")
try:
    while True:
        ready, _, _ = select.select([0,master],[],[])
        if master in ready:
            try: data = os.read(master,8192)
            except OSError: break
            if not data: break
            print(json.dumps(decode.decode(data)))
        if 0 in ready:
            data = os.read(0,8192)
            if not data: break
            while data: data = data[os.write(master,data):]
finally:
    try:
        group = os.tcgetpgrp(master)
        if group > 1 and group != os.getpgrp(): os.killpg(group, signal.SIGHUP)
    except OSError: pass
    os.close(master)
    for i in range(20):
        child,status = os.waitpid(pid,os.WNOHANG)
        if child: sys.exit(os.waitstatus_to_exitcode(status))
        time.sleep(.05)
    os.kill(pid,signal.SIGKILL)
    os.waitpid(pid,0)
    sys.exit(1)
`

export function validPort(value: string) {
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1024 || Number(value) > 65535) throw new Error('Choose a port from 1024 to 65535.')
  return Number(value)
}

export function previewPorts(output: string) {
  const ports = new Set<number>()
  for (const match of output.matchAll(/http:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{1,5})(?=\/|\s|$)/gi)) {
    const port = Number(match[1])
    if (port >= 1024 && port <= 65535) ports.add(port)
  }
  return [...ports].slice(-4)
}

// One SSH exec channel per local TCP stream. Only the numeric port varies, always inside this instance.
export function tunnelArgs(port: number) {
  return ['python3', '-I', '-u', '-c', BRIDGE, String(validPort(String(port)))]
}

const BRIDGE = String.raw`
import base64, os, select, socket, sys
with socket.create_connection(('127.0.0.1',int(sys.argv[1])),timeout=8) as remote:
    remote.settimeout(30)
    pending = b''
    while True:
        ready,_,_ = select.select([0,remote],[],[],120)
        if not ready: break
        if 0 in ready:
            chunk = os.read(0,65536)
            if not chunk: break
            *lines,pending = (pending+chunk).split(b'\n')
            for line in lines: remote.sendall(base64.b64decode(line,validate=True))
        if remote in ready:
            data = remote.recv(32768)
            if not data: break
            print(base64.b64encode(data).decode())
`
