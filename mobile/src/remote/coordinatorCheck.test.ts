import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COORDINATOR_CHECK, parseCheck } from './coordinatorCheck'

describe('what an environment has for a run', () => {
  it('is asked with the desktop\'s own script', () => {
    const rust = readFileSync(join(__dirname, '../../../src-tauri/src/coordinator.rs'), 'utf8').replace(/\r\n/g, '\n')
    expect(/const CHECK: &str = r#"([\s\S]*?)"#;/.exec(rust)?.[1]).toBe(COORDINATOR_CHECK)
  })

  it('is read as the desktop reads it', () => {
    expect(parseCheck('motd\nnode=v22.11.0\ncli=claude\ncli=opencode\ncli=other\ngh=signed-out\n')).toEqual({
      node: 'v22.11.0', nodeOk: true, clis: { claude: true, codex: false, opencode: true }, gh: 'signed-out',
    })
    expect(parseCheck('node=v18.19.1\ngh=missing')).toMatchObject({ node: 'v18.19.1', nodeOk: false, gh: 'missing' })
    expect(parseCheck('node=\n')).toMatchObject({ node: null, nodeOk: false, gh: 'missing' })
    expect(parseCheck('node=v20.0.0\r\ngh=ready\r\n')).toMatchObject({ nodeOk: true, gh: 'ready' })
    for (const odd of ['node=20nightly', 'node=' + 'v22.'.repeat(20), 'gh=whatever', '']) expect(parseCheck(odd)).toMatchObject({ nodeOk: false, gh: 'missing' })
  })

  it.runIf(process.platform === 'linux')('says what the script finds on the PATH', () => {
    const bin = mkdtempSync(join(tmpdir(), 'mango-check-'))
    const tool = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755) }
    const look = () => parseCheck(execFileSync('/bin/sh', ['-c', COORDINATOR_CHECK, 'mango-check'], { env: { PATH: bin } as unknown as NodeJS.ProcessEnv, encoding: 'utf8' }))
    try {
      tool('head', 'read -r line; echo "$line"')
      expect(look()).toEqual({ node: null, nodeOk: false, clis: { claude: false, codex: false, opencode: false }, gh: 'missing' })
      tool('node', 'echo v18.20.0')
      tool('codex', 'exit 0')
      tool('gh', 'exit 1')
      expect(look()).toEqual({ node: 'v18.20.0', nodeOk: false, clis: { claude: false, codex: true, opencode: false }, gh: 'signed-out' })
      tool('node', 'echo v24.1.0')
      tool('gh', 'exit 0')
      expect(look()).toMatchObject({ nodeOk: true, gh: 'ready' })
    } finally { rmSync(bin, { recursive: true }) }
  })
})
