/** Who else has the planner server's space open, and where in it. */

import type { Present } from '../data/source.ts'
import type { People } from '../model.ts'
import { personView, type PersonView } from '../ui/people.ts'

/** One person, with every window they have it open in. */
export interface Online {
  readonly person: PersonView
  /** Those on a page first, the newest first. */
  readonly windows: readonly Present[]
}

const NO_NAMES = { people: {} }

/** Everyone who has it open, by name, whoever looks last. */
export function everyone(present: readonly Present[] | null, people: People | null): Online[] {
  const by = new Map<string, Present[]>()
  for (const p of present ?? []) by.set(p.person, [...(by.get(p.person) ?? []), p])
  return [...by]
    .map(([id, windows]) => ({ person: personView(id, NO_NAMES, people), windows: windows.sort((a, b) => Number(!!b.at) - Number(!!a.at) || b.since - a.since) }))
    .sort((a, b) => Number(a.person.you) - Number(b.person.you) || a.person.name.localeCompare(b.person.name) || a.person.id.localeCompare(b.person.id))
}

export const others = (online: readonly Online[]) => online.filter(o => !o.person.you)

/** The others who look at this collection; with `itemId`, only those who have that item open. */
export function othersAt(online: readonly Online[], collectionId: string, itemId?: string): PersonView[] {
  return others(online)
    .filter(o => o.windows.some(w => w.at?.collectionId === collectionId && (itemId === undefined || w.at.itemId === itemId)))
    .map(o => o.person)
}
