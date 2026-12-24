import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { applyPlan, newOrchestration } from '~/utils/orchestration'
import { wrapRun } from '~/utils/sharedRuns'
import { REFUSED, heldSteer, readTeam, teamId, LAUNCH, CONTROL_TEAM, type TeamAction } from './teams'
import { fileArgs, gitToolArgs, type FileTool } from './workspace'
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

  it('refuses traversal, option injection and non-commit arguments', () => {
    expect(() => fileArgs({ kind: 'read', file: '../outside' })).toThrow()
    expect(() => gitToolArgs({ kind: 'switch', branch: '-C' })).toThrow()
    expect(() => gitToolArgs({ kind: 'show', sha: 'HEAD~', file: 'a' })).toThrow()
    expect(() => teamId('../id')).toThrow()
    expect(gitToolArgs({ kind: 'afterMerge', branch: 'develop' }).map(a => a.slice(-2))).toEqual([['switch', 'develop'], ['pull', '--ff-only']])
  })

  it('switches real git branches and reads history in a disposable repository', () => {
    const cwd = scratch()
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
    try {
      git('init', '-q', '-b', 'main')
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '-m', 'Initial')
      git(...gitToolArgs({ kind: 'create', branch: 'topic' })[0]!.slice(1))
      expect(git('branch', '--show-current').trim()).toBe('topic')
      const log = git(...gitToolArgs({ kind: 'history' })[0]!.slice(1))
      expect(log).toContain('Initial')
      const file = 'folder [1].md'
      writeFileSync(join(cwd, file), 'new line')
      git('add', '--', file)
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', 'commit', '-m', 'File')
      const sha = git('rev-parse', 'HEAD').trim()
      expect(git(...gitToolArgs({ kind: 'commitFiles', sha })[0]!.slice(1))).toBe(file + '\0')
      expect(git(...gitToolArgs({ kind: 'show', sha, file })[0]!.slice(1))).toContain('+new line')
    } finally { rmSync(cwd, { recursive: true }) }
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
    const args = ['-c', LAUNCH, 'test', 'o-1', '5', RUN_SCRIPT, cwd]
    try {
      const input = "import fs from 'node:fs'; fs.writeFileSync('answer', fs.readFileSync(0,'utf8').trim())"
      execFileSync('sh', args, { cwd, env, input, timeout: 5000 })
      const answer = join(cwd, 'answer')
      for (let i = 0; i < 50 && !existsSync(answer); i++) await new Promise(resolve => setTimeout(resolve, 50))
      expect(JSON.parse(readFileSync(answer, 'utf8'))).toEqual({ v: 1, providers: {} })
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
