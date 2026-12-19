import type { CliAgentId } from '~/types/chat'

export type Setup = { agent: CliAgentId; action: 'install' | 'login' }

// Same vendor installers as the desktop environment recipes. No command text from a route or chat.
const install = {
  claude: 'curl -fsSL https://claude.ai/install.sh | bash',
  codex: 'curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh',
  opencode: 'curl -fsSL https://opencode.ai/v2/install | bash -s -- --no-modify-path && mkdir -p ~/.local/bin && ln -sf ~/.opencode/bin/opencode ~/.local/bin/opencode',
}
const login = { claude: ['claude', 'auth', 'login'], codex: ['codex', 'login', '--device-auth'], opencode: ['opencode', 'auth', 'login'] }

export function sessionArgs(setup?: Setup) {
  let args = ['bash', '--noprofile', '--norc', '-i']
  if (setup) {
    if (!Object.hasOwn(login, setup.agent)) throw new Error('Unsupported CLI')
    args = setup.action === 'install' ? ['bash', '-o', 'pipefail', '-c', install[setup.agent]] : login[setup.agent]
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
