/**
 * Which folder a Claude Code session works in: a worktree, never a folder its shell `cd`-ed into.
 *
 *   node --test tests/workdir.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addedWorktree, claudeWorktreeOf, isWithin, removedWorktree, resolveIn, resumedFolder, savedWorktree, worktreeCommands } from '../app/agents/workdir.ts'

const win = 'C:\\Users\\me\\Projects\\Crop Chop'

test('a cd inside the folder the session started in is no move', () => {
  assert.equal(resumedFolder(win, `${win}\\Assets\\_Project\\Scripts`), null)
  assert.equal(resumedFolder(win, 'c:/users/me/projects/crop chop/Assets'), null)
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shop/backend'), null)
  assert.equal(resumedFolder('/tmp/shop', '/private/tmp/shop/src'), null)
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shop/'), null)
})

test('a Claude Code worktree is a move, a cd inside it is the worktree', () => {
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shop/.claude/worktrees/fix'), '/home/me/shop/.claude/worktrees/fix')
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shop/.claude/worktrees/fix/src/app'), '/home/me/shop/.claude/worktrees/fix')
  assert.equal(resumedFolder(`${win}\\.claude\\worktrees\\fix`, `${win}\\.claude\\worktrees\\fix\\Assets`), null)
})

test('leaving a Claude Code worktree goes back to its repository, even after a cd there', () => {
  assert.equal(resumedFolder('/home/me/shop/.claude/worktrees/fix', '/home/me/shop'), '/home/me/shop')
  assert.equal(resumedFolder('/home/me/shop/.claude/worktrees/fix', '/home/me/shop/backend'), '/home/me/shop')
})

test('a folder elsewhere is still a move', () => {
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shop.worktrees/fix'), '/home/me/shop.worktrees/fix')
  assert.equal(resumedFolder('/home/me/shop', '/home/me/shopping'), '/home/me/shopping')
})

test('within: whole path parts only', () => {
  assert.equal(isWithin('/home/me/shop', '/home/me/shopping'), false)
  assert.equal(isWithin('C:\\', 'C:\\x'), true)
  assert.equal(isWithin('/', '/x'), true)
  assert.deepEqual(claudeWorktreeOf('/r/.claude/worktrees/a/b'), { root: '/r/.claude/worktrees/a', repo: '/r' })
  assert.equal(claudeWorktreeOf('/r/.claude/settings.json'), null)
})

test('saved chats moved into a plain folder of their project work in the project again', () => {
  assert.equal(savedWorktree(win, `${win}\\Assets\\_Project\\Scripts`), null)
  assert.equal(savedWorktree('C:\\Users\\me\\Projects\\mango', 'C:\\Users\\me\\Projects\\mango\\src-tauri'), null)
  assert.equal(savedWorktree('env://h/dev/home/agent/work/app', 'env://h/dev/home/agent/work/app/backend'), null)
  assert.equal(savedWorktree(win, win), null)
  // Real worktrees stay.
  assert.equal(savedWorktree('env://h/dev/home/agent/work/app', 'env://h/dev/home/agent/work/app.worktrees/x'), 'env://h/dev/home/agent/work/app.worktrees/x')
  assert.equal(savedWorktree('/home/me/shop', '/home/me/shop/.claude/worktrees/fix'), '/home/me/shop/.claude/worktrees/fix')
  assert.equal(savedWorktree('/home/me/shop', '/home/me/shop/.claude/worktrees/fix/src'), '/home/me/shop/.claude/worktrees/fix')
})

test('git worktree add and remove are read from shell commands', () => {
  // What an agent ran in PowerShell, word for word.
  assert.deepEqual(worktreeCommands('git worktree add -b feat/media-viewer "C:\\Users\\User\\Desktop\\Projects\\mango-media" main'),
    [{ op: 'add', path: 'C:\\Users\\User\\Desktop\\Projects\\mango-media', dir: null, branch: 'feat/media-viewer', ref: 'main' }])
  assert.deepEqual(worktreeCommands('git worktree prune; git branch -D x; git worktree add -b x "..\\mango-x" main'),
    [{ op: 'add', path: '..\\mango-x', dir: null, branch: 'x', ref: 'main' }])
  assert.deepEqual(worktreeCommands('cd /repo && git -C /repo worktree add --lock --reason "wip" ../wt 2>&1 | tail -3'),
    [{ op: 'add', path: '../wt', dir: '/repo', branch: null, ref: null }])
  assert.deepEqual(worktreeCommands("git worktree add -- '../with space' HEAD~1"),
    [{ op: 'add', path: '../with space', dir: null, branch: null, ref: 'HEAD~1' }])
  assert.deepEqual(worktreeCommands('git worktree remove --force ../wt && git branch -d wt'),
    [{ op: 'remove', path: '../wt', dir: null, branch: null, ref: null }])
  assert.deepEqual(worktreeCommands('git worktree list'), [])
  assert.deepEqual(worktreeCommands('git status'), [])
  assert.deepEqual(worktreeCommands('git worktree add'), [])
})

test('a worktree folder resolves where the command ran', () => {
  assert.equal(resolveIn('C:\\Users\\me\\Projects\\mango', '..\\mango-x'), 'C:\\Users\\me\\Projects\\mango-x')
  assert.equal(resolveIn('C:\\Users\\me\\Projects\\mango', '../mango-x/'), 'C:\\Users\\me\\Projects\\mango-x')
  assert.equal(resolveIn('C:\\Users\\me\\Projects\\mango', '/c/Users/me/wt'), 'C:\\Users\\me\\wt')
  assert.equal(resolveIn('C:\\Users\\me\\Projects\\mango', 'D:/wt'), 'D:\\wt')
  assert.equal(resolveIn('/home/me/shop', '../shop-fix'), '/home/me/shop-fix')
  assert.equal(resolveIn('/home/me/shop', '.claude/worktrees/fix'), '/home/me/shop/.claude/worktrees/fix')
  assert.equal(resolveIn('/home/me/shop', '/tmp/wt'), '/tmp/wt')
  assert.equal(resolveIn('/home/me/shop', '~/wt'), null)
})

test('the worktree an add made is the one git lists there, on its branch or by its name', () => {
  const project = 'C:\\Users\\me\\Projects\\mango'
  const list = [
    { path: 'C:/Users/me/Projects/mango', branch: 'main' },
    { path: 'C:/Users/me/Projects/mango-media', branch: 'feat/media' },
    { path: 'C:/Users/me/Projects/mango.worktrees/other', branch: 'other' },
  ]
  const [cmd] = worktreeCommands('git worktree add -b feat/media ../mango-media')
  assert.equal(addedWorktree(list, project, cmd!, resolveIn(project, cmd!.path))?.branch, 'feat/media')
  // Resolved somewhere else (a cd before it): the branch still finds it.
  assert.equal(addedWorktree(list, project, cmd!, 'C:\\elsewhere\\mango-media')?.branch, 'feat/media')
  // No branch given: the folder's name.
  const [plain] = worktreeCommands('git worktree add ~/x/other')
  assert.equal(addedWorktree(list, project, plain!, null)?.path, 'C:/Users/me/Projects/mango.worktrees/other')
  // The add failed, or it was the project itself: nothing to follow.
  const [gone] = worktreeCommands('git worktree add -b nope ../nope')
  assert.equal(addedWorktree(list, project, gone!, resolveIn(project, gone!.path)), null)
  const [self] = worktreeCommands('git worktree add ../mango')
  assert.equal(addedWorktree(list, project, self!, null), null)
})

test('a removed worktree is the chat\'s only when git no longer lists it', () => {
  const tree = '/home/me/shop-fix'
  const [cmd] = worktreeCommands('git worktree remove ../shop-fix')
  assert.equal(removedWorktree([{ path: '/home/me/shop' }], tree, cmd!, resolveIn('/home/me/shop', cmd!.path)), true)
  assert.equal(removedWorktree([{ path: '/home/me/shop' }, { path: tree }], tree, cmd!, resolveIn('/home/me/shop', cmd!.path)), false)
  const [other] = worktreeCommands('git worktree remove ../other')
  assert.equal(removedWorktree([{ path: '/home/me/shop' }], tree, other!, resolveIn('/home/me/shop', other!.path)), false)
})
