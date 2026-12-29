import type { DriveEnd, Driver, Engine } from '../slices/contract.ts'
import type { SliceRun } from '~/types/slices'
import { resumeRun, wishRest } from '../slices/apply.ts'
import { drive } from '../slices/engine.ts'

/**
 * The runs this window drives, one engine for each and never two (`stores/slices.ts`). Whoever wants a run to go on asks
 * `keep`: a run that is driven already stays with its engine, also when it asks twice.
 */

export interface EngineDeps {
  run(id: string): SliceRun | undefined
  /** This window drives the project's runs. */
  mine(run: SliceRun): boolean
  driver(run: SliceRun): Driver
  now(): number
  save(id: string): void
  /** Driving begins or is over: a project with a driven run stays in this window. */
  driving(id: string, on: boolean): void
  /** The run came to rest and nothing makes it go on. */
  ended(run: SliceRun, end: DriveEnd): void
}

export interface Engines {
  has(id: string): boolean
  /** Drives the run if it is `running` and nobody does. */
  keep(id: string): void
  poke(id: string): void
  pause(id: string): boolean
  stop(id: string): boolean
  /** Resume while it still comes to rest: it goes on as soon as it has. False: it is not driven. */
  again(id: string): boolean
  /** The window goes: every run rests as when Mango closes. Resolves once they do. */
  close(): Promise<void>
}

export function createEngines(deps: EngineDeps, start: (run: SliceRun, driver: Driver) => Engine = drive): Engines {
  const engines = new Map<string, { engine: Engine; resting: boolean; again: boolean }>()

  function keep(id: string): void {
    const run = deps.run(id)
    if (!run || run.status !== 'running' || engines.has(id) || !deps.mine(run)) return
    const entry = { engine: start(run, deps.driver(run)), resting: false, again: false }
    engines.set(id, entry)
    deps.driving(id, true)
    void entry.engine.done.then((end) => {
      engines.delete(id)
      deps.driving(id, false)
      const now = deps.run(id)
      if (!now || end === 'lost') return
      if (entry.again && now.status === 'paused' && deps.mine(now) && resumeRun(now, deps.now())) deps.save(id)
      // Also a run the person made go on in the moment its engine came to rest.
      if (now.status === 'running') keep(id)
      else deps.ended(now, end)
    })
  }

  const rest = (id: string, how: (engine: Engine) => void): boolean => {
    const entry = engines.get(id)
    if (!entry) return false
    entry.resting = true
    entry.again = false
    how(entry.engine)
    return true
  }

  return {
    has: id => engines.has(id),
    keep,
    poke: id => engines.get(id)?.engine.poke(),
    pause: id => rest(id, e => e.pause()),
    stop: id => rest(id, e => e.stop('stopped')),
    again(id) {
      const entry = engines.get(id)
      if (!entry) return false
      const run = deps.run(id)
      if (entry.resting && run) {
        entry.again = true
        wishRest(run, null, deps.now())
        deps.save(id)
      }
      return true
    },
    async close() {
      const going = [...engines.keys()].map(id => [id, engines.get(id)!.engine.done] as const)
      for (const [id] of going) rest(id, e => e.stop('closed'))
      await Promise.all(going.map(([, done]) => done))
    },
  }
}
