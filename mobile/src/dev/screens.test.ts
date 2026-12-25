import { expect, it } from 'vitest'
import { routeGaps } from '../../scripts/screens.ts'

/** `pnpm screens` photographs the whole app: a new route needs its entry in the script's list. */
it('photographs every route of src/app', () => {
  expect(routeGaps()).toEqual([])
})
