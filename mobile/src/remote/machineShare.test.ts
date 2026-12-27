/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import { parseShared, toShared } from './chatSyncCore'
import { SCHEME_PREFIX, decode, envFromToken, preview } from './shareLink'
import { asAgent, asAgentPlain, inInstance, line } from './shell'

/**
 * A single machine of the desktop's (`EnvHost::machine`, no Incus) shared with a link: the phone joins it
 * like any shared environment, with no change on this side. The link is the same format; the
 * environment is the machine itself, reached at its own SSH server as the agent user. The command
 * lines below are the ones the desktop runs on the machine as its own entry and as a joined link
 * (`crates/mango-envs/src/join.rs`, `a_machine_link_runs_what_the_machine_runs`, asserts the same lines).
 */

const hostKey = () =>
  Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from('ssh-ed25519'), Buffer.from([0, 0, 0, 32]), Buffer.alloc(32, 5)]).toString('base64')

/** A link as the desktop's `env_share_create` makes it for a machine: `f` is the machine's name, `n` its environment. */
const machineLink = () => SCHEME_PREFIX + Buffer.from(JSON.stringify({
  v: 1, id: 'k3j9x2m4pq', n: 'build-box', f: 'Build box', h: '192.168.1.20', p: 22, u: 'agent',
  k: Buffer.alloc(32, 9).toString('base64url'), hk: hostKey(), e: 1_900_000_000,
})).toString('base64url')

describe('a single machine shared with a link', () => {
  const t = decode(machineLink())
  const env = envFromToken(t, 'p1', 'Build box', 'key-p1', 0)

  it('joins as a shared environment: the machine, as its agent user', () => {
    expect(env.endpoint).toEqual({ host: '192.168.1.20', port: 22, user: 'agent', hostKey: hostKey(), keyId: 'key-p1' })
    expect(env.joined).toEqual({ instance: 'build-box', sharedFrom: 'Build box', shareId: 'k3j9x2m4pq', expiresAt: 1_900_000_000_000 })
    expect(env.server).toBeUndefined()
    expect(preview(t, [])).toMatchObject({ instance: 'build-box', sharedFrom: 'Build box', endpoint: '192.168.1.20:22' })
  })

  it('runs the command lines the desktop runs on the machine', () => {
    const run = asAgent('/home/agent/app', [['MANGO_RUN', 'r1']], ['claude', '-p'])
    expect(line(inInstance(env, 'build-box', 'batch', run))).toBe(
      'env HOME=/home/agent USER=agent LOGNAME=agent SHELL=/bin/bash MANGO_RUN=r1 bash -lc '
      + `'cd -- "$1" || { echo "Mango: the folder $1 does not exist in this environment." >&2; exit 1; }; shift; exec "$@"'`
      + ' mango /home/agent/app claude -p',
    )
    const read = asAgentPlain('/home/agent/app', [], ['git', 'status'])
    expect(inInstance(env, 'build-box', 'batch', read)[0]).toBe('env')
    expect(line(inInstance(env, 'build-box', 'batch', ['sh', '-c', 'id -u']))).toBe("sudo -n -- sh -c 'id -u'")
    expect(() => inInstance(env, 'other', 'batch', run)).toThrow(/build-box only/)
  })

  it('shares chats with the desktop that owns the machine', () => {
    const chat = (projectPath: string): Thread => ({
      id: 'c1', projectPath, title: 'Fix the build', agent: 'claude', model: 'default', mode: 'ask', status: 'working', seen: true,
      createdAt: 1, updatedAt: 2, messages: [{ id: 'm1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'hi' }] }],
    })
    // The desktop's entry for the machine has its own id; the instance is the machine's environment name.
    const desktop = { hostId: 'cb3aaaf8-9e5a-43db-8507-b358ba7cce7b', instance: 'build-box' }
    const phone = { hostId: env.id, instance: env.joined!.instance }
    const fromDesktop = toShared(JSON.stringify(chat(`env://${desktop.hostId}/build-box/home/agent/app`)), desktop)
    expect(fromDesktop).toContain('"env://@/home/agent/app"')
    expect(parseShared(fromDesktop, phone)?.projectPath).toBe('env://p1/build-box/home/agent/app')
    // And back: the phone's copy is the desktop's chat again.
    const fromPhone = toShared(JSON.stringify(chat('env://p1/build-box/home/agent/app')), phone)
    expect(fromPhone).toBe(fromDesktop)
    expect(parseShared(fromPhone, desktop)?.projectPath).toBe(`env://${desktop.hostId}/build-box/home/agent/app`)
  })
})
