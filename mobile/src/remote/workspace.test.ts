import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, linkSync, readFileSync, readdirSync, lstatSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { applyPlan, newOrchestration } from '~/utils/orchestration'
import { wrapRun } from '~/utils/sharedRuns'
import { REFUSED, heldSteer, readTeam, teamId, LAUNCH, CONTROL_TEAM, type TeamAction } from './teams'
import { fileArgs, rulesArgs, type FileTool, type RulesFile, type RulesSave } from './workspace'
import { RUN_SCRIPT } from './sshBackend'

const scratch = () => mkdtempSync(join(tmpdir(), 'mobile-workspace-'))

describe('project tools', () => {
  it('saves only a current answer on a paused environment run and leaves it paused', () => {
    const run = newOrchestration('env://host/dev/home/agent/shop', { agent: 'codex', model: 'default' })
    run.goal = 'Add receipts'
    run.settings.where = 'environment'
    run.settings.planFirst = true
    applyPlan(run, { phases: [{ title: 'Receipts', goal: run.goal, checks: ['Inspect a receipt'] }] })
    run.status = 'paused'
    const d = run.decisions![0]!
    const team = { run, driver: null, rev: 9 }
    const action: TeamAction = { kind: 'steer', team, payload: { kind: 'answer', id: d.id, revision: d.revision, answer: '', action: 'approve' } }
    const answer = heldSteer(team, action, 'answer-1')
    expect(answer.status).toBe('paused')
    expect(answer.plan?.approved).toBe(d.revision)
    expect(d.status).toBe('pending')
    expect(() => heldSteer({ ...team, rev: 10 }, action, 'late')).toThrow(REFUSED.changed)
    expect(() => heldSteer({ ...team, run: answer }, action, 'second')).toThrow(REFUSED.answer)
  })

  it('refuses paths and ids that lead elsewhere', () => {
    expect(() => fileArgs({ kind: 'read', file: '../outside' })).toThrow()
    expect(() => teamId('../id')).toThrow()
  })

  it.runIf(process.platform === 'linux')('edits UTF-8 files using stdin, rejects stale saves and symlinks', () => {
    const cwd = scratch()
    const run = (tool: FileTool) => {
      const [bin, ...args] = fileArgs(tool)
      return JSON.parse(execFileSync(bin!, args, { cwd, input: JSON.stringify(tool), encoding: 'utf8', stdio: 'pipe' }))
    }
    try {
      writeFileSync(join(cwd, 'clip.mp4'), 'not a video')
      expect(() => run({ kind: 'media', file: 'clip.mp4' })).toThrow(/Unsupported media/)
      writeFileSync(join(cwd, 'clip.mp4'), 'xxxxftypisom')
      expect(run({ kind: 'media', file: 'clip.mp4' }).media).toBe(Buffer.from('xxxxftypisom').toString('base64'))
      rmSync(join(cwd, 'clip.mp4'))
      const file = 'Test; $x'
      writeFileSync(join(cwd, file), 'one')
      const { version } = run({ kind: 'read', file })
      const save = { kind: 'save' as const, file, version, content: 'grün' }
      run(save)
      expect(readFileSync(join(cwd, file), 'utf8')).toBe('grün')
      expect(() => run(save)).toThrow(/changed on disk/)
      symlinkSync('/', join(cwd, 'link'))
      expect(() => run({ kind: 'list', file: 'link' })).toThrow()
      expect(run({ kind: 'list', file: '' }).entries).toEqual([{ name: file, folder: false }])
    } finally { rmSync(cwd, { recursive: true }) }
  })

  it.runIf(process.platform === 'linux')('writes the review rules and no other file', () => {
    const cwd = scratch()
    const at = join(cwd, 'REVIEW.md')
    const run = (save?: RulesSave): RulesFile => {
      const [bin, ...args] = rulesArgs(!!save)
      return JSON.parse(execFileSync(bin!, args, { cwd, input: save ? JSON.stringify(save) : '', encoding: 'utf8', stdio: 'pipe' }))
    }
    try {
      expect(run()).toEqual({ content: null, version: null })
      expect(existsSync(at)).toBe(false)
      run({ version: null, content: '- grün; $(x)\n' })
      expect(readFileSync(at, 'utf8')).toBe('- grün; $(x)\n')
      expect(lstatSync(at).mode & 0o777).toBe(0o644)

      // Another device had it open before there was a file.
      expect(run({ version: null, content: '- mine\n' })).toMatchObject({ changed: true, content: '- grün; $(x)\n' })
      const { version } = run()
      writeFileSync(at, '- theirs\n')
      expect(run({ version, content: '- mine\n' })).toMatchObject({ changed: true, content: '- theirs\n' })
      expect(readFileSync(at, 'utf8')).toBe('- theirs\n')
      run({ version: run().version, content: '- both\n' })
      expect(readFileSync(at, 'utf8')).toBe('- both\n')
      expect(readdirSync(cwd)).toEqual(['REVIEW.md'])

      const other = join(cwd, 'other')
      writeFileSync(other, 'secret')
      rmSync(at)
      linkSync(other, at)
      expect(() => run({ version: run().version, content: 'x' })).toThrow(/read-only or shared/)
      expect(readFileSync(other, 'utf8')).toBe('secret')
    } finally { rmSync(cwd, { recursive: true }) }
  })

  it.runIf(process.platform === 'linux')('follows the review rules to a file of the project, and to no other', () => {
    const cwd = scratch()
    const outside = scratch()
    const at = join(cwd, 'REVIEW.md')
    const run = (save?: RulesSave): RulesFile => {
      const [bin, ...args] = rulesArgs(!!save)
      return JSON.parse(execFileSync(bin!, args, { cwd, input: save ? JSON.stringify(save) : '', encoding: 'utf8', stdio: 'pipe' }))
    }
    const leadsTo = (to: string) => { rmSync(at, { force: true }); symlinkSync(to, at) }
    try {
      mkdirSync(join(cwd, 'docs'))
      mkdirSync(join(cwd, '.git'))
      writeFileSync(join(cwd, 'docs/rules.md'), '- one\n')
      writeFileSync(join(cwd, '.git/config'), 'secret')
      writeFileSync(join(cwd, '.env'), 'secret')
      writeFileSync(join(outside, 'rules.md'), 'secret')
      leadsTo('docs/rules.md')
      const { content, version } = run()
      expect(content).toBe('- one\n')
      run({ version, content: '- one\n- two\n' })
      expect(readFileSync(join(cwd, 'docs/rules.md'), 'utf8')).toBe('- one\n- two\n')
      expect(lstatSync(at).isSymbolicLink()).toBe(true)

      for (const to of [join(outside, 'rules.md'), 'docs/none.md', 'docs', '.git/config', '.env', '/dev/zero']) {
        leadsTo(to)
        expect(() => run(), to).toThrow(/leads to no file of this project/)
        expect(() => run({ version: null, content: 'x' }), to).toThrow(/leads to no file of this project/)
      }
      expect(readFileSync(join(outside, 'rules.md'), 'utf8')).toBe('secret')
      rmSync(at)
      mkdirSync(at)
      expect(() => run()).toThrow(/not a text file/)
    } finally {
      rmSync(cwd, { recursive: true })
      rmSync(outside, { recursive: true })
    }
  })

  it('reads the desktop envelope with correct ownership and ignores other projects', () => {
    const path = 'env://h/dev/app'
    const run = newOrchestration(path, { agent: 'codex', model: 'default' })
    run.status = 'running'
    const data = wrapRun(JSON.stringify(run), 'environment', { hostId: 'h', instance: 'dev' })
    const versions = new Map([[run.id, 42]])
    expect(readTeam(path, data, versions)).toMatchObject({ run: { projectPath: path, status: 'running' }, driver: 'environment', rev: 42 })
    expect(readTeam(path + '2', data, versions)).toBeNull()
  })

  it.runIf(process.platform === 'linux')('exercises the detached coordinator handoff and inbox without launching an agent', async () => {
    const cwd = scratch()
    const env = { ...process.env, HOME: cwd }
    const base = join(cwd, '.local/share/mango')
    const dir = join(base, 'coordinator')
    mkdirSync(join(base, 'runs'), { recursive: true })
    writeFileSync(join(base, 'runs/o-1.at'), '5')
    // A Stop the coordinator before it never read is not for this one.
    mkdirSync(dir)
    writeFileSync(join(dir, 'o-1.control'), 'stop\n')
    const args = ['-c', LAUNCH, 'test', 'o-1', '5', RUN_SCRIPT, cwd]
    try {
      const input = "import fs from 'node:fs'; fs.writeFileSync('answer', fs.readFileSync(0,'utf8').trim())"
      execFileSync('sh', args, { cwd, env, input, timeout: 5000 })
      const answer = join(cwd, 'answer')
      for (let i = 0; i < 50 && !existsSync(answer); i++) await new Promise(resolve => setTimeout(resolve, 50))
      expect(JSON.parse(readFileSync(answer, 'utf8'))).toEqual({ v: 1, providers: {} })
      expect(existsSync(join(dir, 'o-1.control'))).toBe(false)
      writeFileSync(join(dir, 'o-1.alive'), '')
      execFileSync('sh', ['-c', CONTROL_TEAM, 'test', 'o-1', 'steer', 'm1'], { cwd, env, input: 'test' })
      expect(readFileSync(join(dir, 'o-1.inbox/m1.json'), 'utf8')).toBe('test')
    } finally { rmSync(cwd, { recursive: true }) }
  }, 10000)
})

it.runIf(process.platform === 'linux')('drives the bundled coordinator in a scratch home and refuses a second launch', async () => {
  const cwd = scratch()
  const at = { hostId: 'host', instance: 'dev' }
  const folder = join(cwd, '.local/share/mango/runs')
  const run = newOrchestration('env://host/dev' + cwd, { agent: 'claude', model: 'default' })
  run.goal = 'Report readiness'
  run.settings.where = 'environment'
  run.settings.commit = false
  const json = join(folder, run.id + '.json')
  const args = ['-c', LAUNCH, 'test', run.id, '5', RUN_SCRIPT, cwd]
  const env = { NODE_ENV: 'test' as const, HOME: cwd, PATH: cwd + ':' + process.env.PATH }
  const input = readFileSync('../src-tauri/resources/coordinator.mjs', 'utf8')
  try {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, run.id + '.at'), '5\n')
    writeFileSync(json, wrapRun(JSON.stringify(run), null, at))
    // Hold the fake CLI until the coordinator receives Stop. Never use a real account.
    writeFileSync(join(cwd, 'claude'), '#!/bin/sh\necho called > called\nexec sleep 30\n', { mode: 0o700 })
    const start = () => execFileSync('sh', args, { cwd, env, input, timeout: 8000, stdio: 'pipe' })
    start()
    for (let n = 0; n < 200 && !existsSync(join(cwd, 'called')); n++) await new Promise(resolve => setTimeout(resolve, 50))
    expect(existsSync(join(cwd, 'called'))).toBe(true)
    expect(start).toThrow(/still active/)
    execFileSync('sh', ['-c', CONTROL_TEAM, 'test', run.id, 'stop', 'm2'], { cwd, env, stdio: 'pipe' })
    for (let n = 0; n < 300; n++) {
      const current = JSON.parse(readFileSync(json, 'utf8')).run
      if (['paused', 'failed'].includes(current.status)) break
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    const result = JSON.parse(readFileSync(json, 'utf8')).run
    expect(['paused', 'failed']).toContain(result.status)
    expect(result.projectPath).toBe('env://@' + cwd)
  } finally { rmSync(cwd, { recursive: true }) }
}, 45000)

it.runIf(process.platform === 'linux')('refuses stale coordinator revisions and stale inbox markers', () => {
  const cwd = scratch()
  const env = { ...process.env, HOME: cwd }
  const base = join(cwd, '.local/share/mango')
  mkdirSync(join(base, 'runs'), { recursive: true })
  writeFileSync(join(base, 'runs/o-2.at'), '8\n')
  try {
    expect(() => execFileSync('sh', ['-c', LAUNCH, 'test', 'o-2', '7', RUN_SCRIPT, cwd], { cwd, env, stdio: 'pipe' })).toThrow(/Run changed/)
    expect(() => execFileSync('sh', ['-c', CONTROL_TEAM, 'test', 'o-2', 'stop', 'm2'], { cwd, env, stdio: 'pipe' })).toThrow(/not active/)
    expect(existsSync(join(base, 'coordinator/o-2.control'))).toBe(false)
  } finally { rmSync(cwd, { recursive: true }) }
})
