/**
 * The environment's shared folders, read and written on disk by the coordinator: `~/.local/share/mango/chats/` and
 * `runs/`, in exactly the formats and with the revision rules of the SSH scripts the desktops use
 * (`src-tauri/src/chats_remote.rs`: `PUT`, `FETCH`, `REMOVE`): `<id>.json` the data, `<id>.at` its revision (ms, first
 * line), `<id>.gone` a tombstone. A save writes a temporary file and renames it, then the revision the same way, and is
 * refused when the copy there is newer than the one it was based on (`stale`) or was deleted (`gone`).
 * Plain Node (`node:fs`), no dependencies. Not in the app's typecheck (it has no Node types): `nuxt.config.ts` leaves it out.
 */

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { CoordinatorStore, Kind, PutResult } from './store.ts'

/** The store in the environment: the shared folders and the coordinator's own (`~/.local/share/mango/coordinator`). */
export function diskStore(home: string, runId: string): CoordinatorStore {
  const folders = new SharedFolders(home)
  const own = join(home, '.local', 'share', 'mango', 'coordinator')
  const alive = join(own, `${runId}.alive`)
  const control = join(own, `${runId}.control`)
  const inbox = join(own, `${runId}.inbox`)
  return {
    read: (k, id) => folders.read(k, id),
    rev: (k, id) => folders.rev(k, id),
    put: (k, id, base, rev, data) => folders.put(k, id, base, rev, data),
    alive(on) {
      if (!on) { try { rmSync(alive, { force: true }) } catch { /* stale soon anyway */ } return }
      try {
        mkdirSync(own, { recursive: true, mode: 0o700 })
        writeFileSync(alive, `${Date.now()}\n`, { mode: 0o600 })
      } catch { /* next time */ }
    },
    takeControl() {
      let word: string
      try { word = readFileSync(control, 'utf8').trim() } catch { return null }
      try { rmSync(control, { force: true }) } catch { /* acted on anyway */ }
      return word
    },
    takeMessages() {
      let names: string[]
      try { names = readdirSync(inbox).filter(n => /^[A-Za-z0-9-]{1,64}\.json$/.test(n)).sort() } catch { return [] }
      const out: unknown[] = []
      for (const name of names.slice(0, 50)) {
        const file = join(inbox, name)
        try { out.push(JSON.parse(readFileSync(file, 'utf8'))) } catch { /* unreadable: dropped */ }
        try { rmSync(file, { force: true }) } catch { /* read already */ }
      }
      return out
    },
  }
}

const ID = /^[A-Za-z0-9_-]{1,64}$/

export class SharedFolders {
  readonly home: string
  constructor(home: string) { this.home = home }

  dir(kind: Kind): string {
    return join(this.home, '.local', 'share', 'mango', kind)
  }

  private ready(kind: Kind): string {
    const d = this.dir(kind)
    mkdirSync(d, { recursive: true, mode: 0o700 })
    try { chmodSync(d, 0o700) } catch { /* as the script: best effort */ }
    return d
  }

  /** The saved revision of `id`, or null when there is none (or it is unreadable). */
  rev(kind: Kind, id: string): number | null {
    if (!ID.test(id)) return null
    try {
      const first = readFileSync(join(this.dir(kind), `${id}.at`), 'utf8').split('\n', 1)[0]!.trim()
      return /^\d+$/.test(first) ? Number(first) : null
    } catch {
      return null
    }
  }

  gone(kind: Kind, id: string): boolean {
    return ID.test(id) && existsSync(join(this.dir(kind), `${id}.gone`))
  }

  /** The saved data of `id` and its revision; null when there is none. */
  read(kind: Kind, id: string): { text: string; rev: number } | null {
    if (!ID.test(id) || this.gone(kind, id)) return null
    try {
      const text = readFileSync(join(this.dir(kind), `${id}.json`), 'utf8')
      return { text, rev: this.rev(kind, id) ?? 0 }
    } catch {
      return null
    }
  }

  /** `PUT`: saves `data` as revision `rev`, unless the copy there is newer than `base`, or was deleted. */
  put(kind: Kind, id: string, base: number, rev: number, data: string): PutResult {
    if (!ID.test(id)) throw new Error(`${JSON.stringify(id)} is not an id.`)
    const d = this.ready(kind)
    if (existsSync(join(d, `${id}.gone`))) return 'gone'
    const have = this.rev(kind, id)
    if (have !== null && have > base) return 'stale'
    writeFileSync(join(d, `.${id}.tmp`), data, { mode: 0o600 })
    renameSync(join(d, `.${id}.tmp`), join(d, `${id}.json`))
    writeFileSync(join(d, `.${id}.at.tmp`), `${rev}\n`, { mode: 0o600 })
    renameSync(join(d, `.${id}.at.tmp`), join(d, `${id}.at`))
    return 'ok'
  }
}

