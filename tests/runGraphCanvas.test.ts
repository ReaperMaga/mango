/**
 * The Graph view canvas's pure decisions (`app/utils/runGraphCanvas.ts`): attempt labels that tell an interrupted
 * try from its pending retry, reasons that read by status (a closed phase names the step that decided it, never a
 * wait), keyboard reachability of every node including expanded phase headers, the camera's drawn set staying the
 * same object across pans, Follow handing keyboard focus over, and Fit on runs too large to read whole.
 *
 *   node --test tests/runGraphCanvas.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { GraphLayout, GraphViewport, RunGraph } from '../app/types/runGraph.ts'
import { mockRunGraph, type GraphScenario } from '../app/utils/mockRunGraph.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { layoutRun, phaseGroups } from '../app/utils/runGraphLayout.ts'
import { inView } from '../app/utils/runGraphTraversal.ts'
import {
  drawSet, fitViewport, followStep, initialViewport, panViewport, readingOrder, RENDER_LIMITS, worldWindow,
} from '../app/utils/runGraphViewport.ts'
import {
  REGION_ZOOM, attemptLabels, fitOrRegion, followFocus, frameOf, isFrame, keyboardNeighbor, keyboardRect, reasonWords,
  stableDraw, stableWindow,
} from '../app/utils/runGraphCanvas.ts'

const VIEW = { width: 880, height: 503 }
const NARROW = { width: 640, height: 380 }

function project(scenario: GraphScenario) {
  const run = mockRunGraph(scenario)
  return projectRun(run, { now: run.updatedAt, observedAt: run.updatedAt, freshness: 'local' })
}
const allPhases = (graph: RunGraph) => [...phaseGroups(graph).keys()]
const placed = (v: Partial<GraphViewport> = {}): GraphViewport => ({ ...initialViewport(), zoom: 1, offset: { x: 0, y: 0 }, ...v })

// ---------------------------------------------------------------------------------------------------------
// Attempts

test('an interrupted try and its pending retry read differently', () => {
  const { graph, live } = project('interrupted')
  const labels = attemptLabels(graph)
  const encode = graph.nodes.filter(n => n.kind === 'task' && n.title === 'Encode rows')
  assert.equal(encode.length, 2)
  const tried = encode.find(n => n.attempt?.tryNumber !== null && n.attempt?.tryNumber !== undefined)!
  const logical = encode.find(n => n !== tried)!
  assert.equal(live.nodes.get(tried.id)?.status, 'interrupted')
  assert.deepEqual(labels.get(tried.id), { round: null, attempt: 1, retry: false })
  assert.deepEqual(labels.get(logical.id), { round: null, attempt: 2, retry: true })
  // A step tried once keeps no attempt label, and a lone first completion check is not called a retry.
  const parse = graph.nodes.find(n => n.kind === 'task' && n.title === 'Parse columns')!
  assert.deepEqual(labels.get(parse.id), { round: null, attempt: null, retry: false })
  const completion = graph.nodes.find(n => n.kind === 'completion')!
  assert.equal(labels.get(completion.id)?.attempt, null)
  // Computed once per graph object.
  assert.equal(attemptLabels(graph), labels)
})

test('review rounds stay numbered, one-based', () => {
  const { graph } = project('review-loop')
  const labels = attemptLabels(graph)
  const rounds = graph.nodes.filter(n => n.kind === 'review' && n.attempt?.round !== null && n.attempt?.round !== undefined)
  assert.ok(rounds.length > 0)
  for (const n of rounds) assert.equal(labels.get(n.id)?.round, n.attempt!.round! + 1)
})

// ---------------------------------------------------------------------------------------------------------
// Reasons

test('a closed phase names the step that decided it, a pending step waits for one', () => {
  const has = () => true
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'unverified', has), { key: 'because', nodeId: 'v', label: '' })
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'failed', has), { key: 'because', nodeId: 'v', label: '' })
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'v' }, 'queued', has), { key: 'waitFor', nodeId: 'v', label: '' })
  // A node not in the graph is not named.
  assert.deepEqual(reasonWords({ code: 'prerequisite', nodeId: 'gone' }, 'finished', () => false), { key: 'reason.prerequisite', nodeId: null, label: '' })
  assert.deepEqual(reasonWords({ code: 'decision', nodeId: 'd' }, 'waiting', has), { key: 'reason.decision', nodeId: null, label: '' })
  assert.deepEqual(reasonWords({ code: 'decision', nodeId: 'd' }, 'finished', has), { key: 'because', nodeId: 'd', label: '' })
  assert.deepEqual(reasonWords({ code: 'file', label: 'a.ts', heldByNodeId: 'w' }, 'blocked', has), { key: 'fileBy', nodeId: 'w', label: 'a.ts' })
  assert.deepEqual(reasonWords({ code: 'file', label: 'a.ts', heldByNodeId: null }, 'blocked', has), { key: 'inspect.r_file', nodeId: null, label: 'a.ts' })
  assert.deepEqual(reasonWords({ code: 'limit' }, 'incomplete', has), { key: 'reason.limit', nodeId: null, label: '' })
  assert.equal(reasonWords(null, 'finished', has), null)
})

test('closed phases of a finished mock run never read as waiting', () => {
  for (const scenario of ['historical', 'incomplete', 'large'] as const) {
    const { graph, live } = project(scenario)
    const ids = new Set(graph.nodes.map(n => n.id))
    for (const n of graph.nodes.filter(x => x.kind === 'phase')) {
      const s = live.nodes.get(n.id)
      const words = reasonWords(s?.reason, s?.status, id => ids.has(id))
      if (!words || s?.reason?.code !== 'prerequisite') continue
      assert.equal(words.key, 'because', `${scenario}: ${n.id} is ${s.status}`)
      assert.ok(words.nodeId && ids.has(words.nodeId))
    }
  }
})

// ---------------------------------------------------------------------------------------------------------
// Keyboard

const DIRECTIONS = ['left', 'right', 'up', 'down'] as const

function reachable(graph: RunGraph, layout: GraphLayout, expanded: readonly string[]) {
  const order = readingOrder(graph, layout)
  const seen = new Set<string>([order[0]!, order[order.length - 1]!])
  const queue = [...seen]
  for (let i = 0; i < queue.length; i++) {
    for (const dir of DIRECTIONS) {
      const next = keyboardNeighbor(graph, layout, expanded, queue[i]!, dir)
      if (next && !seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return { order, seen }
}

for (const scenario of ['parallel', 'review-loop', 'interrupted', 'large'] as const) {
  test(`every step and every expanded phase header is reachable by arrows (${scenario})`, () => {
    const { graph } = project(scenario)
    const expanded = allPhases(graph)
    const layout = layoutRun(graph, expanded)
    if (scenario === 'large') assert.ok(layout.nodes.size >= 209, `large has ${layout.nodes.size} nodes`)
    const { order, seen } = reachable(graph, layout, expanded)
    const headers = order.filter(id => isFrame(graph, layout, expanded, id))
    assert.equal(headers.length, expanded.length)
    for (const id of headers) assert.ok(seen.has(id), `header ${id} unreachable`)
    assert.equal(seen.size, order.length)
  })
}

test('Up from any member reaches its phase header, Down from the header returns to the member', () => {
  const { graph } = project('large')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  for (const id of readingOrder(graph, layout)) {
    const frame = frameOf(graph, layout, expanded, id)
    if (!frame) continue
    let at: string | null = id
    for (let i = 0; i < 50 && at && at !== frame; i++) at = keyboardNeighbor(graph, layout, expanded, at, 'up')
    assert.equal(at, frame, `Up from ${id}`)
    assert.equal(keyboardNeighbor(graph, layout, expanded, frame, 'down', id), id)
    // Without a remembered member, Down still enters the frame.
    const first = keyboardNeighbor(graph, layout, expanded, frame, 'down')
    assert.equal(first && frameOf(graph, layout, expanded, first), frame)
    // Left and right from a header leave the frame.
    for (const dir of ['left', 'right'] as const) {
      const side = keyboardNeighbor(graph, layout, expanded, frame, dir)
      assert.notEqual(side && frameOf(graph, layout, expanded, side), frame)
    }
  }
})

test('a header takes focus at its frame\'s top left; collapsed groups and steps use their own rect', () => {
  const { graph } = project('parallel')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  const frame = readingOrder(graph, layout).find(id => isFrame(graph, layout, expanded, id))!
  const box = layout.nodes.get(frame)!
  const rect = keyboardRect(graph, layout, expanded, frame)!
  assert.equal(rect.x, box.x)
  assert.equal(rect.y, box.y)
  assert.ok(rect.height < box.height && rect.width <= box.width)
  const collapsed = layoutRun(graph, [])
  assert.deepEqual(keyboardRect(graph, collapsed, [], frame), collapsed.nodes.get(frame))
})

// ---------------------------------------------------------------------------------------------------------
// Camera and tiles

test('a pan inside a tile keeps the window and the drawn set the same objects', () => {
  const { graph } = project('large')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  let v = placed({ expandedPhaseIds: expanded })
  let window = stableWindow(undefined, worldWindow(v, VIEW))
  let draw = stableDraw(undefined, drawSet(graph, layout, window, v.zoom))
  let windows = 0, draws = 0
  for (let i = 0; i < 40; i++) {
    v = panViewport(v, -4, 0)
    const w = stableWindow(window, worldWindow(v, VIEW))
    const d = stableDraw(draw, drawSet(graph, layout, w, v.zoom))
    if (w !== window) windows++
    if (d !== draw) draws++
    window = w; draw = d
  }
  // 160 px of panning crosses at most one tile boundary at 100 %.
  assert.ok(windows <= 1, `window changed ${windows} times`)
  assert.ok(draws <= 1, `drawn set changed ${draws} times`)
})

test('at Fit every pan frame keeps the drawn set even when the window moves', () => {
  const { graph } = project('large')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  let v = { ...fitViewport(placed({ expandedPhaseIds: expanded }), layout, VIEW) }
  let window = worldWindow(v, VIEW)
  let draw = drawSet(graph, layout, window, v.zoom)
  assert.ok(draw.nodes.length >= 209)
  let draws = 0
  // At about 2 % a view pixel is some 50 world pixels: ten 2 px frames stay inside the fit's padding.
  for (let i = 0; i < 10; i++) {
    v = panViewport(v, 2, 0)
    window = stableWindow(window, worldWindow(v, VIEW))
    const d = stableDraw(draw, drawSet(graph, layout, window, v.zoom))
    if (d !== draw) draws++
    draw = d
  }
  assert.equal(draws, 0)
})

test('a changed drawn set is a new object', () => {
  const a = { nodes: ['a', 'b'], edges: ['e'], capped: false, compact: false }
  assert.equal(stableDraw(a, { ...a, nodes: ['a', 'b'] }), a)
  assert.notEqual(stableDraw(a, { ...a, nodes: ['a'] }), a)
  assert.notEqual(stableDraw(a, { ...a, compact: true }), a)
  const r = { x: 0, y: 0, width: 512, height: 512 }
  assert.equal(stableWindow(r, { ...r }), r)
  assert.notEqual(stableWindow(r, { ...r, x: 512 }), r)
})

// ---------------------------------------------------------------------------------------------------------
// Follow and focus

test('Follow moves keyboard focus off a step it left out of view, to the followed step', () => {
  const before = placed({ offset: { x: 0, y: 0 } })
  const after = placed({ offset: { x: -1200, y: 0 } })
  const focused = { x: 100, y: 100, width: 176, height: 44 }
  assert.equal(followFocus(focused, before, after, VIEW, 'next'), 'next')
  // Still in view: focus stays.
  assert.equal(followFocus(focused, before, placed({ offset: { x: -50, y: 0 } }), VIEW, 'next'), null)
  // The view did not move, or nothing is followed: focus stays.
  assert.equal(followFocus(focused, before, before, VIEW, 'next'), null)
  assert.equal(followFocus(focused, before, after, VIEW, null), null)
})

test('Follow across the parallel and review-loop snapshots hands focus from a finished task to the recheck', () => {
  // The reported case: focus on Encode rows while the same run moves on to its review loop.
  const later = project('review-loop')
  const expanded = allPhases(later.graph)
  const layout = layoutRun(later.graph, expanded)
  const encode = later.graph.nodes.find(n => n.kind === 'task' && n.title === 'Encode rows')!
  const focused = keyboardRect(later.graph, layout, expanded, encode.id)!
  // The person was looking at Encode rows when the update came.
  const v = placed({ follow: true, expandedPhaseIds: expanded, offset: { x: 40 - focused.x, y: 40 - focused.y } })
  const step = followStep(later.graph, later.live, layout, v, NARROW, null)
  assert.notEqual(step.viewport, v)
  assert.equal(later.graph.nodes.find(n => n.id === step.target)?.kind, 'recheck')
  assert.ok(inView(focused, v.offset, v.zoom, NARROW))
  assert.ok(!inView(focused, step.viewport.offset, step.viewport.zoom, NARROW))
  const to = followFocus(focused, v, step.viewport, NARROW, step.target)
  assert.equal(to, step.target)
  assert.ok(inView(layout.nodes.get(to!)!, step.viewport.offset, step.viewport.zoom, NARROW))
})

// ---------------------------------------------------------------------------------------------------------
// Fit

test('Fit uses the whole graph when readable and a region otherwise, including at 960 x 600', () => {
  for (const scenario of ['parallel', 'review-loop', 'incomplete', 'interrupted'] as const) {
    const { graph } = project(scenario)
    for (const expanded of [[], allPhases(graph)]) {
      const layout = layoutRun(graph, expanded)
      const v = placed({ expandedPhaseIds: expanded })
      for (const view of [VIEW, NARROW]) {
        const { viewport, region } = fitOrRegion(v, layout, view, null)
        const full = fitViewport(v, layout, view)
        assert.equal(region, full.zoom < REGION_ZOOM)
        if (region) assert.equal(viewport.zoom, REGION_ZOOM)
        else assert.deepEqual(viewport, full)
      }
    }
  }
})

test('Fit on a huge run shows a readable region around the anchor, then the whole run on the next Fit', () => {
  const { graph } = project('large')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  const v = placed({ expandedPhaseIds: expanded })
  const whole = fitViewport(v, layout, VIEW)
  assert.ok(whole.zoom < REGION_ZOOM, `whole fit at ${whole.zoom}`)
  const order = readingOrder(graph, layout)
  // The canvas anchors on a node's keyboard rect: an expanded phase's header, not its whole frame.
  const anchor = keyboardRect(graph, layout, expanded, order[Math.floor(order.length / 2)]!)!
  const first = fitOrRegion(v, layout, VIEW, anchor)
  assert.equal(first.region, true)
  assert.equal(first.viewport.zoom, REGION_ZOOM)
  assert.ok(REGION_ZOOM >= RENDER_LIMITS.compactZoom, 'the region shows words')
  assert.ok(inView(anchor, first.viewport.offset, first.viewport.zoom, VIEW))
  // Fit again from there: the whole run, however small.
  const again = fitOrRegion(first.viewport, layout, VIEW, anchor, first.region)
  assert.equal(again.region, false)
  assert.deepEqual(again.viewport, whole)
  // Asked for explicitly.
  assert.deepEqual(fitOrRegion(v, layout, VIEW, anchor, true), { viewport: whole, region: false })
  // Without an anchor the region starts at the run's start.
  const start = fitOrRegion(v, layout, VIEW, null)
  assert.equal(start.region, true)
  assert.ok(inView(layout.nodes.get(order[0]!)!, start.viewport.offset, start.viewport.zoom, VIEW))
  // The region draws a readable number of nodes, not the whole run.
  const drawn = drawSet(graph, layout, worldWindow(first.viewport, VIEW), first.viewport.zoom)
  assert.ok(drawn.nodes.length < layout.nodes.size / 2 && !drawn.compact)
})

test('nothing here changes its inputs', () => {
  const { graph, live } = project('large')
  const expanded = allPhases(graph)
  const layout = layoutRun(graph, expanded)
  const v = Object.freeze(placed({ expandedPhaseIds: Object.freeze([...expanded]) }))
  const snapshot = JSON.stringify([graph, [...layout.nodes], v, [...live.nodes]])
  attemptLabels(graph)
  fitOrRegion(v, layout, VIEW, null)
  for (const id of readingOrder(graph, layout).slice(0, 40)) for (const dir of DIRECTIONS) keyboardNeighbor(graph, layout, expanded, id, dir)
  assert.equal(JSON.stringify([graph, [...layout.nodes], v, [...live.nodes]]), snapshot)
})
