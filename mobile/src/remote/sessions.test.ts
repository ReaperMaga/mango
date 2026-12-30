import { expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { loginPage, loreServer, previewPorts, sessionArgs, tunnelArgs, validPort } from './sessions'

it('only suggests explicit local HTTP ports and never forwards arbitrary hosts or arguments', () => {
  expect(previewPorts('http://localhost:3000/ http://0.0.0.0:3000 http://127.0.0.1:8081 http://example.com:3030')).toEqual([3000, 8081])
  for (const arg of ['22', '8080;ls', '3000/path', '65536', '', 'hostname:8000']) expect(() => validPort(arg)).toThrow()
  expect(() => tunnelArgs(NaN)).toThrow()
  expect(sessionArgs({ agent: 'codex', action: 'login' }).slice(-3)).toEqual(['codex', 'login', '--device-auth'])
})

it('signs in to Lore at a checked address, given as an argument of its own', () => {
  expect(sessionArgs({ lore: 'lores://Lore.example.com:41337', action: 'login' }).slice(-2)).toEqual(['mango-lore', 'lores://lore.example.com:41337'])
  expect(['lore.example.com:41337', 'lores://h:443', 'lore://[::1]:5', ' h/ '].map(loreServer)).toEqual(['lore://lore.example.com', 'lores://h', 'lore://[::1]:5', 'lore://h'])
  for (const bad of ['', 'lore://', 'https://h', 'lore://h/repo', 'lore://h;id', 'lore://u@h', '$(id)', '--help', 'h:0', 'lore://-h', 'h?x']) expect(() => loreServer(bad), bad).toThrow(/not a Lore server/)
})

it.runIf(process.platform === 'linux')('forwards binary bytes through the SSH relay and closes on EOF', async () => {
  const server = createServer(socket => { socket.on('data', data => socket.write(data)) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  const [bin, ...args] = tunnelArgs(typeof addr === 'object' && addr ? addr.port : 0)
  const child = spawn(bin!, args)
  const done = once(child, 'close')
  try {
    const data = Buffer.from([255, 0, 10, 2, 1]).toString('base64')
    const response = once(child.stdout, 'data')
    child.stdin.write(data.slice(0, 3))
    child.stdin.write(data.slice(3) + '\n')
    expect(String((await response)[0]).trim()).toEqual(data)
    child.stdin.end()
    expect((await done)[0]).toBe(0)
  } finally { child.kill(); server.close() }
}, 15000)

it.runIf(process.platform === 'linux')('delivers prompts without a newline, Ctrl+C and exit from a real pty', async () => {
  const [bin, ...args] = sessionArgs()
  const child = spawn(bin!, args, { env: { ...process.env, INPUTRC: '/dev/null', PROMPT_COMMAND: '' } })
  let text = ''
  const done = once(child, 'close')
  const waitFor = async (value: string) => {
    for (let i = 0; i < 100 && !text.includes(value); i++) await new Promise(resolve => setTimeout(resolve, 40))
    expect(text).toContain(value)
  }
  child.stdout.on('data', chunk => { text += chunk })
  try {
    await waitFor('$ ')
    child.stdin.write("printf 'ready-%s' 42; sleep 20\n")
    await waitFor('ready-42')
    child.stdin.write('\x03')
    await waitFor('^C')
    child.stdin.write('exit 0\n')
    expect((await done)[0]).toBe(0)
  } finally { child.kill() }
}, 15000)

it('only offers the matching CLI sign-in destination', () => {
  const claude = { agent: 'claude', action: 'login' } as const
  const codex = { agent: 'codex', action: 'login' } as const
  const url = 'https://claude.ai/oauth/authorize?state=a%2Bb&scope=one+two'
  const device = 'https://auth.openai.com/codex/device'
  expect(loginPage(claude, url)).toBe(url)
  expect(loginPage(codex, '  ' + device + '\n')).toBe(device)
  expect(loginPage(claude, url.replace('claude.ai', 'claude.ai@example.org'))).toBeUndefined()
  expect(loginPage(codex, device + '?redirect=elsewhere')).toBeUndefined()
  expect(loginPage(codex, url)).toBeUndefined()
  expect(loginPage(undefined, url)).toBeUndefined()
})
