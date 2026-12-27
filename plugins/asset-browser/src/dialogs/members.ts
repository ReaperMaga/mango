/**
 * Who is in a collection, changed at once: a row shows what was asked for, and goes back with the reason when the place says no.
 * One change after another, so that the last answer is the last word.
 */

import { computed, onBeforeUnmount, reactive, shallowReactive, shallowRef } from 'vue'
import { useAssets } from '../context.ts'
import type { Access, Member, Person } from '../model.ts'
import { reasonOf } from './places.ts'

export interface MemberRow extends Person {
  access: Access
  busy: boolean
  /** Why the last change of it did not go through. */
  problem: string | null
}

interface Answer { people: Member[]; others: Person[] }
/** `access` null: taken out. */
interface Change { person: Person; access: Access | null }

const byName = (a: Person, b: Person) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)

export function useMembers(key: string) {
  const { store } = useAssets()
  const id = key.slice(key.indexOf(':') + 1)
  const source = store.sourceOf(key)
  const people = source?.people ?? null
  const answer = shallowRef<Answer | null>(null)
  const error = shallowRef<string | null>(null)
  const pending = shallowReactive(new Map<string, Change>())
  const problems = reactive(new Map<string, string>())
  /** Someone who could not be added has no row to say it on. */
  const refused = shallowRef<{ person: Person; why: string } | null>(null)
  let queue: Promise<unknown> = Promise.resolve()
  let writes = 0
  let reading = false
  let again = false

  async function read() {
    if (!people) return
    if (reading) { again = true; return }
    reading = true
    const before = writes
    try {
      const now = await people.list(id)
      // An answer from before a change made here would undo it on the screen.
      if (before === writes && !pending.size) answer.value = now
      else again = true
      error.value = null
    } catch (e) {
      error.value = reasonOf(e)
    } finally {
      reading = false
    }
    if (again && !pending.size) {
      again = false
      void read()
    }
  }

  async function change(person: Person, access: Access | null): Promise<boolean> {
    if (!people) return false
    const mine: Change = { person, access }
    pending.set(person.id, mine)
    problems.delete(person.id)
    refused.value = null
    writes++
    const turn = queue.then(() => (access ? people.set(id, person.id, access) : people.remove(id, person.id)))
    queue = turn.catch(() => {})
    try {
      answer.value = await turn
      return true
    } catch (e) {
      if (answer.value?.people.some(p => p.id === person.id)) problems.set(person.id, reasonOf(e))
      else refused.value = { person, why: reasonOf(e) }
      return false
    } finally {
      if (pending.get(person.id) === mine) pending.delete(person.id)
      if (!pending.size && again) {
        again = false
        void read()
      }
    }
  }

  const rows = computed<MemberRow[] | null>(() => {
    if (!answer.value) return null
    const there = new Map<string, Person & { access: Access }>(answer.value.people.map(p => [p.id, p]))
    for (const { person, access } of pending.values()) {
      if (access) there.set(person.id, { ...person, access })
      else there.delete(person.id)
    }
    return [...there.values()].sort(byName)
      .map(({ id: who, name, handle, access }) => ({ id: who, name, handle, access, busy: pending.has(who), problem: problems.get(who) ?? null }))
  })
  /** Who else could be added; only told to those who manage it. */
  const others = computed<Person[]>(() => {
    const inside = new Set(rows.value?.map(r => r.id))
    const all = new Map([...answer.value?.others ?? [], ...answer.value?.people ?? []].map(p => [p.id, p]))
    return [...all.values()].filter(p => !inside.has(p.id)).sort(byName)
  })

  const stop = source?.listen((e) => { if (e.type === 'collections') void read() })
  onBeforeUnmount(() => stop?.())
  void read()

  return { rows, others, error, refused, read, set: change, remove: (person: Person) => change(person, null) }
}
