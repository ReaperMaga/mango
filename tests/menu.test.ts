/** The model menu's own logic: how high a list is, where the menus stand, where the pointer is heading, type-ahead. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atControl, atRow, besideMenu, listHeight, opensUp, roomAt } from '../app/utils/menuLayout.ts'
import { pointerPath } from '../app/utils/menuPointer.ts'
import { typeAhead } from '../app/utils/menuTyping.ts'

const one = { height: 28, cut: 14 }
const two = { height: 48, cut: 16 }
const head = { height: 28, cut: 14 }
const many = (n: number) => Array.from({ length: n }, () => one)

test('a list is as high as its rows, and a longer one ends in the middle of a name', () => {
  assert.equal(listHeight([two, two, head, one], 334), 152)
  assert.equal(listHeight(many(12), 336), 336)
  assert.equal(listHeight(many(12), 335), 11 * 28 + 14)
  // 6 rows and 14px more would cut the seventh between its name and its hint: through the name instead.
  assert.equal(listHeight(Array.from({ length: 9 }, () => two), 334), 6 * 48 + 16)
  // A heading may be the last thing in view: it says what is under it.
  assert.equal(listHeight([one, head, one, one], 45), 42)
  assert.equal(listHeight(many(3), 5), 14, 'half a row is the least')
  assert.equal(listHeight([], 334), 0)
})

const win = { width: 960, height: 600 }
const control = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 28 })

test('a menu opens down where it fits, else up where it fits, else where there is more room', () => {
  assert.equal(opensUp(control(0, 100), 300, win), false)
  assert.equal(opensUp(control(0, 540), 100, win), true)
  assert.equal(opensUp(control(0, 280), 400, win), false)
  assert.equal(opensUp(control(0, 300), 400, win), true)
  assert.equal(roomAt(control(0, 540), true, win), 528)
  assert.equal(roomAt(control(0, 540), false, win), 120)
})

test('a menu stands 4px from its control and 8px inside the window', () => {
  assert.deepEqual(atControl(control(300, 540), { width: 232, height: 100 }, true, win), { left: 300, top: 436, right: 532, bottom: 536 })
  assert.deepEqual(atControl(control(900, 100), { width: 232, height: 100 }, false, win), { left: 720, top: 132, right: 952, bottom: 232 })
})

const menu = { left: 300, top: 436, right: 532, bottom: 536 }
const row = { top: 472, bottom: 500 }

test('the menu beside it goes to the right, else to the left, else over it', () => {
  assert.equal(besideMenu(menu, 304, win), 536)
  assert.equal(besideMenu({ ...menu, left: 720, right: 952 }, 304, win), 412)
  assert.equal(besideMenu(menu, 304, { width: 600, height: 600 }), null)

  const beside = atRow(menu, row, true, 304, win, () => 350)
  assert.deepEqual(beside, { left: 536, top: 186, right: 840, bottom: 536, over: false }, 'the bottom edges are level')
  assert.equal(atRow({ ...menu, top: 100, bottom: 200 }, { top: 108, bottom: 136 }, false, 304, win, () => 350).top, 100, 'the top ones when it opens down')

  let room = 0
  const over = atRow(menu, row, true, 304, { width: 600, height: 600 }, (r) => { room = r; return 200 })
  assert.deepEqual(over, { left: 288, top: 268, right: 592, bottom: 468, over: true })
  assert.equal(room, 460)
})

test('beside a menu with next to no room under it, the other one reaches further up', () => {
  let room = 0
  const low = { ...menu, top: 452, bottom: 552 }
  const at = atRow(low, { top: 460, bottom: 488 }, false, 304, win, (r) => { room = r; return 226 })
  assert.deepEqual([room, at.top, at.bottom], [240, 366, 592])
  assert.equal(atRow({ ...menu, top: 332, bottom: 432 }, { top: 340, bottom: 368 }, false, 304, win, r => r).top, 332, 'with a little more it is level')
})

test('a menu too short to reach its row stands level with the row', () => {
  const first = { top: 444, bottom: 472 }
  assert.equal(atRow({ ...menu, top: 336 }, { top: 344, bottom: 372 }, true, 304, win, () => 72).top, 336)
  assert.equal(atRow(menu, first, true, 304, win, () => 72).top, 436)
})

const box = { left: 536, top: 186, right: 840, bottom: 536 }
/** A pointer that moved from one point to the other in steps of 20 ms. */
function moved(...points: Array<[number, number]>) {
  const path = pointerPath()
  points.forEach(([x, y], i) => path.moved({ x, y, t: i * 20 }, true))
  return path
}

test('a pointer on its way to the open menu is told from one that goes past it', () => {
  assert.equal(moved([400, 500], [410, 480], [420, 460]).leadsTo(box), true, 'far up in it')
  assert.equal(moved([400, 450], [402, 470], [403, 490]).leadsTo(box), false, 'down the agents')
  assert.equal(moved([520, 490], [500, 490]).leadsTo(box), false, 'away from it')
  assert.equal(moved([700, 500], [600, 500], [520, 500], [530, 500]).leadsTo(box), true, 'only the last pixels count')
  assert.equal(pointerPath().leadsTo(box), false)
})

test('an event without a move is none', () => {
  const path = pointerPath()
  path.moved({ x: 5, y: 5, t: 0 }, false)
  assert.equal(path.still, true, 'the menu opened under a resting pointer')
  path.moved({ x: 5, y: 9, t: 20 }, true)
  assert.equal(path.still, false)
  path.moved({ x: 5, y: 9, t: 40 }, true)
  assert.equal(path.still, true)
})

test('after a rest the pointer\'s way starts anew', () => {
  const path = pointerPath()
  path.moved({ x: 400, y: 440, t: 0 }, true)
  path.moved({ x: 400, y: 500, t: 20 }, true)
  path.moved({ x: 409, y: 500, t: 500 }, true)
  assert.equal(path.leadsTo(box), true)
})

test('letters go to the row that begins with them', () => {
  const names = ['Claude Code', 'Codex', 'OpenCode', 'DeepSeek']
  const typed = typeAhead()
  assert.equal(typed.find('c', 0, names, 0), 1, 'one letter goes on from the marked row')
  assert.equal(typed.find('c', 100, names, 1), 0, 'and round')
  assert.equal(typed.find('o', 1000, names, 0), 2)
  assert.equal(typed.find('c', 5000, names, -1), 0)
  assert.equal(typed.find('o', 5100, names, 0), 1, 'more letters spell a name')
  assert.equal(typed.find('d', 5200, names, 1), 1, 'and stay on it')
  assert.equal(typed.find('x', 9000, names, 1), -1)
  assert.equal(typed.find('x', 9900, [], -1), -1)
})

test('a space belongs to the name that is being typed, and else chooses', () => {
  const names = ['V4.1 Flash', 'V4 Pro']
  const typed = typeAhead()
  assert.equal(typed.typing(0), false)
  let at = 0
  for (const [i, c] of [...'v4 p'].entries()) {
    if (c === ' ') assert.equal(typed.typing(i * 100), true)
    at = typed.find(c, i * 100, names, at)
  }
  assert.equal(names[at], 'V4 Pro')
  assert.equal(typed.typing(1000), false)
})
