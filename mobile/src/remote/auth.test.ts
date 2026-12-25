import { describe, expect, it } from 'vitest'
import { AUTH_SCRIPT, parseAuthOutput, parseClaude, parseCodex, parseOpencode } from './auth'
import type { AgentAuth } from './auth'

const empty = (agent: 'claude' | 'codex' | 'opencode'): AgentAuth => ({ agent, installed: true, version: null, loggedIn: false, account: null, plan: null, organization: null, method: null, detail: null })

describe('parseClaude', () => {
  it('reads the JSON the CLI prints', () => {
    const a = empty('claude')
    parseClaude('{"loggedIn":true,"authMethod":"claude.ai","email":"a@b.c","subscriptionType":"max"}', a)
    expect(a).toMatchObject({ loggedIn: true, account: 'a@b.c', plan: 'max', method: 'claude.ai', organization: null })
  })

  it('drops a personal organization name and keeps a real one', () => {
    const a = empty('claude')
    parseClaude('{"loggedIn":true,"email":"a@b.c","orgName":"a@b.c\'s Organization"}', a)
    expect(a.organization).toBeNull()
    parseClaude('{"loggedIn":true,"email":"a@b.c","orgName":"Acme"}', a)
    expect(a.organization).toBe('Acme')
  })

  it('falls back to a sentence', () => {
    const a = empty('claude')
    parseClaude('Not logged in\n', a)
    expect(a).toMatchObject({ loggedIn: false, detail: 'Not logged in' })
  })
})

describe('parseCodex', () => {
  it('reads how it signed in', () => {
    const a = empty('codex')
    parseCodex(true, 'Logged in using ChatGPT\n', a)
    expect(a).toMatchObject({ loggedIn: true, method: 'ChatGPT' })
  })

  it('is signed out on a non-zero exit even when the words say otherwise', () => {
    const a = empty('codex')
    parseCodex(false, 'Not logged in\n', a)
    expect(a.loggedIn).toBe(false)
    parseCodex(false, 'Logged in using ChatGPT', a)
    expect(a.loggedIn).toBe(false)
  })
})

describe('parseAuthOutput', () => {
  it('lists both agents, with what each said', () => {
    const out = [
      '@@claude', '@@version 2.1.3 (Claude Code)', '{"loggedIn":true,"email":"a@b.c","subscriptionType":"pro"}', '@@exit 0',
      '@@codex', '@@version ', 'Not logged in', '@@exit 1', '',
    ].join('\n')
    const [claude, codex] = parseAuthOutput(out)
    expect(claude).toMatchObject({ agent: "claude", installed: true, version: "2.1.3", loggedIn: true, plan: "pro" })
    expect(codex).toMatchObject({ agent: 'codex', installed: true, version: null, loggedIn: false, detail: 'Not logged in' })
  })

  it('marks an agent that printed nothing as not installed', () => {
    const [claude, codex] = parseAuthOutput('@@codex\nLogged in using ChatGPT\n@@exit 0\n')
    expect(claude).toMatchObject({ agent: 'claude', installed: false })
    expect(codex).toMatchObject({ installed: true, loggedIn: true, method: 'ChatGPT' })
    expect(parseAuthOutput('').every(a => !a.installed)).toBe(true)
  })

  it('never lets output that looks like a marker fake an agent', () => {
    const [claude] = parseAuthOutput('@@claude\n@@exit 0 extra\n@@codex 3\n@@exit 0\n')
    expect(claude?.installed).toBe(true)
  })

  it('has a script that only runs the CLIs\' status commands', () => {
    expect(AUTH_SCRIPT).toContain('claude auth status')
    expect(AUTH_SCRIPT).toContain('codex login status')
    expect(AUTH_SCRIPT).not.toMatch(/auth\.json|credentials/)
  })
})

describe('OpenCode', () => {
  const v1Empty = '\u250c  Credentials \u001b[90m~/.local/share/opencode/auth.json\n\u2502\n\u2514  0 credentials\n'
  const v1Some = '\u250c  Credentials ~/.local/share/opencode/auth.json\n\u2502\n\u25cf  \u001b[0mAnthropic \u001b[90moauth\n\u2502\n\u25cf  OpenAI \u001b[90mapi\n\u2514  2 credentials\n\n\u250c  Environment\n\u2502\n\u25cf  OpenAI \u001b[90mOPENAI_API_KEY\n\u2514  1 environment variable\n'

  it('is usable with no sign-in at all (free models)', () => {
    const a = empty('opencode')
    parseOpencode(true, v1Empty, a)
    expect(a).toMatchObject({ loggedIn: true, method: 'opencode', account: 'Free models only', opencodeGo: false })
    const b = empty('opencode')
    parseOpencode(true, '[]\n', b)
    expect(b).toMatchObject({ loggedIn: true, account: 'Free models only', opencodeGo: false })
  })

  it('names the providers of a 1.x text list', () => {
    const a = empty('opencode')
    parseOpencode(true, v1Some, a)
    expect(a).toMatchObject({ account: 'Anthropic, OpenAI', opencodeGo: false })
    const b = empty('opencode')
    parseOpencode(true, '\u25cf  OpenCode Go \u001b[90mapi\n', b)
    expect(b).toMatchObject({ account: 'OpenCode Go', opencodeGo: true })
  })

  it('names the providers of a 2.x JSON list', () => {
    const a = empty('opencode')
    parseOpencode(true, '[{"id":"anthropic","name":"Anthropic","connections":[]},{"id":"opencode-go","name":"Go","connections":[]}]', a)
    expect(a).toMatchObject({ account: 'Anthropic, OpenCode Go', opencodeGo: true })
  })

  it('stays usable when the list cannot be read, and claims nothing about providers', () => {
    const a = empty('opencode')
    parseOpencode(false, 'boom', a)
    expect(a).toMatchObject({ loggedIn: true, method: 'opencode', account: null })
    expect(a.opencodeGo).toBeUndefined()
    const b = empty('opencode')
    parseOpencode(true, '[not json', b)
    expect(b).toMatchObject({ loggedIn: true, account: null })
  })

  it('is read from the script\'s block', () => {
    const [, , oc] = parseAuthOutput('@@opencode\n[]\n@@exit 0\n')
    expect(oc).toMatchObject({ agent: 'opencode', installed: true, loggedIn: true, account: 'Free models only' })
    expect(parseAuthOutput('')[2]).toMatchObject({ agent: 'opencode', installed: false, loggedIn: false })
    expect(AUTH_SCRIPT).toContain('opencode auth list --standalone --format json')
  })
})
