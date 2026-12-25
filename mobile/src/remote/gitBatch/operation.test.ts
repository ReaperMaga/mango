import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import { utf8Encode } from '../bytes'
import { createSshBackend } from '../sshBackend'
import type { Env } from '../types'
import {
  abortOperation, cleanMessage, conflictHistory, ConflictsError, continueOperation, FILES, mergedName, ontoName, parseOperation, parseState,
  skipOperation, STATE, stateWords, stoppedOnConflicts, takenWhole, takeSide,
} from './operation'
import { readUnready } from '@/screens/branches/merging'

/* ---------- a scratch repository, reached by the real backend's own command lines ---------- */

const base = mkdtempSync(join(tmpdir(), 'mango-operation-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const quiet = { ...process.env, HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', LC_ALL: 'C', GIT_EDITOR: 'false' }
/** Every command that went over the "connection". The tests overlap: look for one's own repository in it. */
const sent: string[] = []

const env: Env = {
  id: 'j', name: 'dev', addedAt: 0, endpoint: { host: 'h', port: 22, user: 'agent', keyId: 'k', hostKey: 'x' },
  joined: { instance: 'dev', sharedFrom: 'forge/dev', shareId: 's', expiresAt: null },
}
const real = createSshBackend({
  newId: () => 'run',
  ssh: {
    async run(_at: unknown, command: string, options?: RunOptions) {
      sent.push(command)
      return new Promise((resolve) => {
        const child = execFile('bash', ['-c', command.replace('HOME=/home/agent', `HOME=${base}`)], { env: quiet, encoding: 'utf8', maxBuffer: 1 << 28 },
          (_failed, stdout, stderr) => resolve({ code: child.exitCode, stdout, stderr }))
        child.stdin!.on('error', () => {}).end(options?.stdin ?? '')
      })
    },
  } as unknown as SshApi,
})
real.setEnvLookup(() => env)

let made = 0
class Repo {
  readonly path: string
  constructor(readonly dir = join(base, `repo ${++made} [x]`), init = true) {
    this.path = `env://j/dev${dir}`
    if (!init) return
    mkdirSync(dir)
    this.git('init', '-q', '-b', 'main')
    this.identity()
  }
  identity() { for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) this.git('config', k!, v!) }
  git(...args: string[]): string { return execFileSync('git', args, { cwd: this.dir, env: quiet, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  write(file: string, text: string) { mkdirSync(dirname(join(this.dir, file)), { recursive: true }); writeFileSync(join(this.dir, file), text) }
  read(file: string): string { return readFileSync(join(this.dir, file), 'utf8') }
  has(file: string): boolean { return existsSync(join(this.dir, file)) }
  /** Writes the files, commits everything and gives the commit's id. */
  commit(message: string, files: Record<string, string> = {}): string {
    for (const [f, text] of Object.entries(files)) this.write(f, text)
    this.git('add', '-A')
    this.git('commit', '-q', '--allow-empty', '-m', message)
    return this.oid()
  }
  oid(rev = 'HEAD'): string { return this.git('rev-parse', rev).trim() }
  subjects(rev = 'HEAD'): string[] { return this.git('log', '--format=%s', rev).trim().split('\n') }
}

/** `main` and `side` both changed the odd-named file; `side` deleted `gone.txt`, which `main` changed. On `main`. */
const ODD = "pages/[id] ä's $(x).txt"
function clash(): Repo {
  const r = new Repo()
  r.commit('base', { [ODD]: 'base\n', 'gone.txt': 'base\n', 'z.txt': 'z\n' })
  r.git('switch', '-q', '-c', 'side')
  r.git('rm', '-q', 'gone.txt')
  r.commit('side work', { [ODD]: 'side\n' })
  r.git('switch', '-q', 'main')
  r.commit('main work', { [ODD]: 'main\n', 'gone.txt': 'main\n' })
  return r
}
/** `side` has three commits, the first and the last clash with `main`. On `side`. */
function three(): Repo {
  const r = new Repo()
  r.commit('base', { a: 'base\n', b: 'base\n' })
  r.git('switch', '-q', '-c', 'side')
  r.commit('one', { a: 'side\n' })
  r.commit('two', { c: 'side\n' })
  r.commit('three', { b: 'side\n' })
  r.git('switch', '-q', 'main')
  r.commit('main work', { a: 'main\n', b: 'main\n' })
  r.git('switch', '-q', 'side')
  return r
}
/** Runs git where it is expected to stop. */
const stops = (r: Repo, ...args: string[]) => expect(() => r.git(...args)).toThrow()
const refused = async (p: Promise<unknown>): Promise<Error> => {
  try { await p } catch (e) { return e as Error }
  throw new Error('It was not refused.')
}

const rust = readFileSync(new URL('../../../../src-tauri/src/git/operation.rs', import.meta.url), 'utf8')

describe('the state of an operation, as operation.rs reads it', () => {
  const A = '9d4788ea0403fe49e59fe4996912e89cb3715e2f'
  const B = 'a303afd3ca3f4bff44632632b6e963dfbb8b1079'
  const op = (files: Record<string, string>, branch: string | null = 'main', upstream: string | null = null) => parseOperation(new Map(Object.entries(files)), branch, upstream)

  it('runs the desktop\'s script with its files, byte for byte', () => {
    expect(STATE).toBe(/const STATE: &str = r#"([\s\S]*?)"#;/.exec(rust)![1])
    expect(FILES).toEqual([.../const FILES: &\[&str\] = &\[([\s\S]*?)\];/.exec(rust)![1]!.matchAll(/"([^"]+)"/g)].map(m => m[1]))
    expect(stateWords()).toEqual(['sh', '-c', STATE, 'sh', ...FILES])
  })

  it('names what is merged', () => {
    expect(mergedName("Merge branch 'feature/x'\n\n# Conflicts:\n#\ta.txt\n", null)).toBe('feature/x')
    expect(mergedName("Merge branch 'x' into dev\n", null)).toBe('x')
    expect(mergedName("Merge remote-tracking branch 'origin/main'", null)).toBe('origin/main')
    expect(mergedName("Merge branch 'main' of github.com:o/r", 'origin/main')).toBe('origin/main')
    expect(mergedName("Merge tag 'v1.2'", null)).toBe('v1.2')
    for (const none of ["Merge ''", 'Squashed commit', '']) expect(mergedName(none, null), none).toBeNull()
  })

  it('drops the comments of a message', () => {
    expect(cleanMessage("Merge branch 'x'\n\n# Conflicts:\n#\ta.txt\n")).toBe("Merge branch 'x'")
    expect(cleanMessage('# only\n\n')).toBeNull()
  })

  it('reads the files git keeps', () => {
    expect(op({})).toBeNull()
    expect(op({ MERGE_HEAD: `${A}\n`, MERGE_MSG: "Merge branch 'feature/x'\n\n# Conflicts:\n" }))
      .toMatchObject({ kind: 'merge', branch: 'main', incoming: 'feature/x', message: "Merge branch 'feature/x'", revs: ['HEAD', A] })
    expect(op({ MERGE_HEAD: A })!.incoming).toBe('9d4788e')
    expect(op({
      'rebase-merge/head-name': 'refs/heads/feature/x\n', 'rebase-merge/onto': `${A}\n`, 'rebase-merge/orig-head': `${B}\n`, 'rebase-merge/msgnum': '2\n',
      'rebase-merge/end': '5\n', 'rebase-merge/stopped-sha': `${B}\n`, 'rebase-merge/message': 'feat one\n\nbody\n# Conflicts:\n',
      'onto-refs': 'refs/heads/feature/x\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/heads/main\n',
    }, null)).toEqual({ kind: 'rebase', branch: 'feature/x', incoming: 'main', commit: 'a303afd', subject: 'feat one', step: 2, steps: 5, message: 'feat one\n\nbody', revs: [A, B] })
    // Only the hash when no ref points there; the remote branch over a tag.
    expect(op({ 'rebase-merge/head-name': 'detached HEAD', 'rebase-merge/onto': A }, null)).toMatchObject({ branch: null, incoming: '9d4788e' })
    expect(ontoName('refs/tags/v1\nrefs/remotes/origin/main\n', null)).toBe('origin/main')
    // The apply backend, and `git am`, which is no rebase.
    expect(op({ 'rebase-apply/rebasing': '', 'rebase-apply/head-name': 'refs/heads/x', 'rebase-apply/onto': A, 'rebase-apply/next': '1', 'rebase-apply/last': '3' }, null))
      .toMatchObject({ kind: 'rebase', step: 1, steps: 3 })
    expect(op({ 'rebase-apply/applying': '', 'rebase-apply/next': '1' }, 'x')).toBeNull()
    expect(op({ CHERRY_PICK_HEAD: B, MERGE_MSG: 'feat one\n\n# Conflicts:\n' })).toMatchObject({ kind: 'cherry-pick', commit: 'a303afd', subject: 'feat one' })
    expect(op({ REVERT_HEAD: B, MERGE_MSG: 'Revert "feat one"\n\nThis reverts commit x.\n' })).toMatchObject({ kind: 'revert', subject: 'Revert "feat one"' })
    // Junk in a state file is never a hash passed on.
    expect(op({ MERGE_HEAD: '--upload-pack=x' })).toMatchObject({ incoming: null, revs: null })
  })

  it('reads the script\'s output, also cut short', () => {
    const m = parseState(utf8Encode("MERGE_HEAD\0abc\n\0MERGE_MSG\0Merge branch 'x'\n\0onto-refs\0refs/heads/main\n\0"))
    expect([m.get('MERGE_HEAD'), m.get('onto-refs')]).toEqual(['abc\n', 'refs/heads/main\n'])
    expect(parseState(utf8Encode('')).size).toBe(0)
    expect(parseState(utf8Encode('MERGE_HEAD\0abc\0MERGE_MSG')).size).toBe(1)
  })

  it('names at most twelve files in conflict', () => {
    expect(stoppedOnConflicts([], 'Merge')).toBeNull()
    const e = stoppedOnConflicts(Array.from({ length: 14 }, (_, i) => `f${i}`), 'Merge')!
    expect(e.message).toContain('Merge stopped: conflicts in 14 files.\n  f0\n')
    expect(e.message).toContain('  f11\n  …and 2 more\nResolve them')
    expect(e.files).toHaveLength(14)
  })
})

// Every step starts a login shell and git: slow beside other tests, so they overlap, each in a repository of its own.
describe('ways out, on real repositories', { timeout: 30_000, concurrent: true }, () => {
  it('has nothing in progress in a clean, an unborn and no repository', async () => {
    const r = new Repo()
    expect(await real.gitOperation(r.path)).toBeNull()
    r.commit('one')
    expect(await real.gitOperation(r.path)).toBeNull()
    expect(await real.gitOperation(`env://j/dev${base}`)).toBeNull()
    for (const act of [abortOperation, continueOperation, skipOperation, conflictHistory]) await expect(act(real, r.path)).rejects.toThrow(/^Nothing is in progress here any more/)
  })

  it('reads a merge in one round trip, from a folder below too, and aborts it', async () => {
    const r = clash()
    const was = r.oid()
    stops(r, 'merge', 'side')
    mkdirSync(join(r.dir, 'sub'))
    const op = await real.gitOperation(`${r.path}/sub`)
    expect(sent.filter(c => c.includes(basename(r.dir)))).toHaveLength(1)
    expect(op).toEqual({ kind: 'merge', branch: 'main', incoming: 'side', commit: null, subject: null, step: null, steps: null, message: "Merge branch 'side'", revs: ['HEAD', r.oid('side')] })
    expect(await conflictHistory(real, r.path)).toEqual({ ours: ['main work'], theirs: ['side work'] })
    expect(await abortOperation(real, r.path)).toBe('Merge aborted. Everything is as it was before it started.')
    expect([await real.gitOperation(r.path), r.oid(), r.read(ODD), r.git('status', '--porcelain')]).toEqual([null, was, 'main\n', ''])
  })

  it('takes either side of a file, or its deletion, and finishes the merge', async () => {
    const r = clash()
    stops(r, 'merge', 'side')
    const early = await refused(continueOperation(real, r.path))
    expect(early).toBeInstanceOf(ConflictsError)
    expect(early.message).toBe('2 files still have conflicts. Resolve them, then continue.')
    expect((early as ConflictsError).files.toSorted()).toEqual(['gone.txt', ODD])
    await takeSide(real, r.path, ODD, 'theirs')
    expect(r.read(ODD)).toBe('side\n')
    await takeSide(real, r.path, ODD, 'ours')
    expect(r.read(ODD)).toBe('main\n')
    // Still in conflict until it is staged.
    expect(r.git('ls-files', '-u')).toContain('pages')
    await takeSide(real, r.path, 'gone.txt', 'ours')
    expect(r.read('gone.txt')).toBe('main\n')
    await takeSide(real, r.path, 'gone.txt', 'theirs')
    expect([r.has('gone.txt'), r.git('ls-files', '-u', 'gone.txt')]).toEqual([false, ''])
    await expect(takeSide(real, r.path, 'gone.txt', 'ours')).rejects.toThrow('gone.txt is not in conflict any more.')
    await expect(takeSide(real, r.path, '../x', 'ours')).rejects.toThrow(/not a path inside/)
    await expect(takeSide(real, r.path, ODD, 'base' as 'ours')).rejects.toThrow('"base" is not a side of a conflict')
    await expect(skipOperation(real, r.path)).rejects.toThrow('A merge has no commit to skip. Abort it, or resolve and finish it.')
    expect((await refused(continueOperation(real, r.path))).message).toBe('1 file still has conflicts. Resolve it, then continue.')
    r.git('add', '-A')
    expect(await continueOperation(real, r.path)).toBe('Merge finished.')
    expect(r.subjects()[0]).toBe("Merge branch 'side'")
    expect(r.git('status', '--porcelain')).toBe('')
  })

  it('asks for a side before a file is marked resolved that git could not merge by lines', async () => {
    const r = new Repo()
    const bytes = (file: string, ...of: number[]) => writeFileSync(join(r.dir, file), new Uint8Array(of))
    r.write('text', 'a\nb\n'); r.write('gone', 'x\n'); bytes('bin', 0, 1, 2); bytes('-odd [b].png', 0, 1); r.write('was bin', 'text\n')
    // Text that only shows markers and was committed that way.
    r.write('doc', '<<<<<<< not a conflict\nb\n')
    r.commit('base')
    r.git('switch', '-q', '-c', 'side')
    r.write('text', 'a\nside\n'); bytes('bin', 0, 3); bytes('-odd [b].png', 0, 3); r.write('was bin', 'side\n'); r.write('doc', '<<<<<<< not a conflict\nside\n'); rmSync(join(r.dir, 'gone'))
    bytes('new', 0, 3)
    r.write('large', `side\n${'x\n'.repeat(2_700_000)}`)
    r.commit('side')
    r.git('switch', '-q', 'main')
    r.write('text', 'a\nmain\n'); bytes('bin', 0, 4); bytes('-odd [b].png', 0, 4); bytes('was bin', 0, 4); r.write('gone', 'main\n'); r.write('doc', '<<<<<<< not a conflict\nmain\n')
    bytes('new', 0, 4)
    r.write('large', `main\n${'x\n'.repeat(2_700_000)}`)
    r.commit('main')
    stops(r, 'merge', 'side')
    const state = (file: string, taken = false) => readUnready(real, r.path, file, taken)

    expect(await state('text')).toEqual({ markers: 1 })
    // Taking a side is not enough when the file was changed since.
    expect(await state('text', true)).toEqual({ markers: 1 })
    r.write('text', 'a\nboth\n')
    expect(await state('text')).toBeNull()
    // Both sides changed them: ours is in the folder as it was, so the diff has nothing to say.
    for (const file of ['bin', '-odd [b].png', 'was bin', 'new']) {
      expect([file, await real.gitDiff(r.path, file), await state(file), await state(file, true)]).toEqual([file, '', 'noSide', null])
    }
    await takeSide(real, r.path, 'bin', 'theirs')
    expect([await state('bin'), await state('bin', true)]).toEqual(['noSide', null])
    expect([await state('gone'), await state('gone', true)]).toEqual(['noSide', null])
    expect(await takenWhole(real, r.path, 'large')).toBe(true)
    expect(await state('doc')).toEqual({ markers: 1 })
    r.write('doc', '<<<<<<< not a conflict\nboth\n')
    expect(await state('doc')).toBeNull()
    r.git('add', '--', 'bin')
    expect(await takenWhole(real, r.path, 'bin')).toBe(false)
    await expect(takenWhole(real, r.path, '../x')).rejects.toThrow(/not a path inside/)
  })

  it('takes a side of a file named like an option', async () => {
    const r = new Repo()
    r.commit('base', { '-c': 'base\n' })
    r.git('switch', '-q', '-c', 'side')
    r.commit('side', { '-c': 'side\n' })
    r.git('switch', '-q', 'main')
    r.commit('main', { '-c': 'main\n' })
    stops(r, 'merge', 'side')
    await takeSide(real, r.path, '-c', 'theirs')
    expect(r.read('-c')).toBe('side\n')
  })

  it('walks a rebase over several stops with continue', async () => {
    const r = three()
    stops(r, 'rebase', 'main')
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'rebase', branch: 'side', incoming: 'main', subject: 'one', step: 1, steps: 3, revs: [r.oid('main'), r.oid('side')] })
    expect(await conflictHistory(real, r.path, 2)).toEqual({ ours: ['main work'], theirs: ['three', 'two'] })
    // For a rebase, "theirs" is the commit being applied.
    await takeSide(real, r.path, 'a', 'theirs')
    r.git('add', '-A')
    const next = await refused(continueOperation(real, r.path))
    expect(next.message).toBe('Rebase stopped: conflicts in 1 file.\n  b\nResolve them in the Changes view, or abort from the bar at its top.')
    expect((next as ConflictsError).files).toEqual(['b'])
    expect(await real.gitOperation(r.path)).toMatchObject({ subject: 'three', step: 3, steps: 3 })
    await takeSide(real, r.path, 'b', 'theirs')
    r.git('add', '-A')
    expect(await continueOperation(real, r.path)).toBe('Rebase finished: side is up to date with main.')
    expect(r.subjects()).toEqual(['three', 'two', 'one', 'main work', 'base'])
  })

  it('skips commits of a rebase, and aborts one', async () => {
    const r = three()
    const was = r.oid()
    stops(r, 'rebase', 'main')
    expect(await refused(skipOperation(real, r.path))).toBeInstanceOf(ConflictsError)
    expect(await skipOperation(real, r.path)).toBe('Rebase finished: side is up to date with main.')
    expect(r.subjects()).toEqual(['two', 'main work', 'base'])
    r.git('reset', '-q', '--hard', was)
    stops(r, 'rebase', 'main')
    expect(await abortOperation(real, r.path)).toMatch(/^Rebase aborted\./)
    expect([r.oid(), r.git('branch', '--show-current').trim()]).toEqual([was, 'side'])
  })

  it('says where a rebase that is being edited stopped', async () => {
    const r = new Repo()
    for (const s of ['base', 'one', 'two']) r.commit(s, { [s]: s })
    execFileSync('git', ['rebase', '-q', '-i', 'HEAD~2'], { cwd: r.dir, env: { ...quiet, GIT_SEQUENCE_EDITOR: 'sed -i.bak s/^pick/edit/' }, stdio: 'ignore' })
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'rebase', step: 1, steps: 2 })
    expect(await continueOperation(real, r.path)).toBe('Rebase stopped at step 2 of 2.')
    expect(await continueOperation(real, r.path)).toMatch(/^Rebase finished: main is up to date with/)
  })

  it('finishes, skips and aborts a cherry-pick and a revert, on a detached HEAD too', async () => {
    const r = clash()
    r.git('switch', '-q', '--detach')
    const picked = r.oid('side')
    stops(r, 'cherry-pick', 'side')
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'cherry-pick', branch: null, incoming: picked.slice(0, 7), commit: picked.slice(0, 7), subject: 'side work', revs: ['HEAD', picked] })
    expect(await conflictHistory(real, r.path)).toEqual({ ours: [], theirs: ['side work'] })
    expect(await skipOperation(real, r.path)).toBe('Cherry-pick finished.')
    stops(r, 'cherry-pick', 'side')
    await takeSide(real, r.path, ODD, 'theirs')
    r.git('add', '-A')
    expect(await continueOperation(real, r.path)).toBe('Cherry-pick finished.')
    expect(r.subjects()[0]).toBe('side work')

    const back = clash()
    const first = back.oid()
    back.commit('later', { [ODD]: 'later\n' })
    stops(back, 'revert', '--no-edit', first)
    expect(await real.gitOperation(back.path)).toMatchObject({ kind: 'revert', branch: 'main', subject: 'Revert "main work"' })
    await expect(skipOperation(real, back.path)).rejects.toThrow('A revert has no commit to skip.')
    expect(await abortOperation(real, back.path)).toMatch(/^Revert aborted\./)
    expect(back.subjects()[0]).toBe('later')
  })
})
