/**
 * Which place a project dialog starts at. Plain Node:
 *
 *   node --test tests/projectPlace.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeForNew, placeToBrowse } from '../app/utils/projectPlace.ts'

const LOCAL = '/home/me/shop'
const DEV = { hostId: 'host-1', instance: 'dev' }
const BOX = { hostId: 'host-2', instance: 'box' }
const IN_DEV = 'env://host-1/dev/home/agent/work/api'
const IN_BOX = 'env://host-2/box/home/agent/work/site'
const all = () => true
const notDev = (p: { instance: string }) => p.instance !== 'dev'

test('a new project starts beside the project in view', () => {
  assert.deepEqual(placeForNew(IN_DEV, all), DEV)
  assert.equal(placeForNew(LOCAL, all), null)
  assert.equal(placeForNew(null, all), null)
})

test('a new project starts on this computer when that environment cannot take it', () => {
  assert.equal(placeForNew(IN_DEV, notDev), null)
})

test('browsing starts in the environment in view, then the latest one used', () => {
  assert.deepEqual(placeToBrowse(IN_DEV, [IN_BOX], [DEV, BOX], all), DEV)
  assert.deepEqual(placeToBrowse(LOCAL, [LOCAL, IN_BOX, IN_DEV], [DEV, BOX], all), BOX)
  assert.deepEqual(placeToBrowse(IN_DEV, [IN_DEV, IN_BOX], [BOX], notDev), BOX)
})

test('browsing takes the only environment there is, and asks among several', () => {
  assert.deepEqual(placeToBrowse(null, [], [BOX], all), BOX)
  assert.equal(placeToBrowse(null, [], [DEV, BOX], all), null)
  assert.equal(placeToBrowse(LOCAL, [LOCAL], [], all), null)
})
