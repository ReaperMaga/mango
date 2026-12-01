/**
 * A single machine's Lore server as the form has it (Add machine, and the machine's Lore server dialog):
 * how it runs, where it listens, its sign-in and its entry in Settings > Version control system > Lore. Turned into the
 * `LoreSetup` the backend checks again (`lore_machines::clean_setup`). Plain TypeScript, no Vue.
 */
import type { LoreMachineRuntime, LoreSetup } from '../types/ipc'
import { normalizeLoreServer } from './lore.ts'
import { ALL_V4, LORE_PORT, validListenAddress, validPublishPort } from './lorePublish.ts'
import { type LoreSignInDraft, draftFrom, draftValid, signInFrom } from './loreSignIn.ts'

export interface MachineLoreDraft {
  runtime: LoreMachineRuntime
  /** Where it listens: an address of the machine, or 0.0.0.0 / :: for all of them. */
  address: string
  port: string
  signInOn: boolean
  signIn: LoreSignInDraft
  /** Its entry in Settings > Version control system > Lore. */
  name: string
  url: string
  /** The user typed these: they stop following the machine's name and address. */
  nameEdited: boolean
  urlEdited: boolean
  /** The user picked an address: a look at the machine no longer picks one. */
  addressTouched: boolean
}

/** A fresh draft, or one for a server set up before (`setup`, with its entry). */
export function machineLoreDraft(setup: LoreSetup | null, entry: { name: string; url: string } | null = null): MachineLoreDraft {
  return {
    runtime: setup?.runtime ?? 'auto',
    address: setup ? setup.address.replace(/^\[(.*)\]$/, '$1') : ALL_V4,
    port: String(setup?.listenPort ?? LORE_PORT),
    signInOn: !!setup?.auth,
    signIn: draftFrom(setup?.auth ?? null),
    name: entry?.name ?? '',
    url: entry?.url ?? '',
    nameEdited: !!entry,
    urlEdited: !!entry,
    addressTouched: !!setup,
  }
}

export function setupFromDraft(d: MachineLoreDraft): LoreSetup {
  return {
    runtime: d.runtime,
    address: d.address.trim(),
    listenPort: Number(d.port.trim()),
    auth: d.signInOn ? signInFrom(d.signIn) : null,
  }
}

/**
 * What is wrong with the draft, for the form to stop on: `listen`, `signIn` or `url` (with `taken`, the name
 * of another saved server at the same address). Null when it can be set up.
 */
export function machineLoreProblem(
  d: MachineLoreDraft,
  others: ReadonlyArray<{ id: string; name: string; url: string }>,
  self: string | null,
): { field: 'listen' | 'signIn' | 'url'; taken?: string } | null {
  if (!validListenAddress(d.address) || !validPublishPort(d.port)) return { field: 'listen' }
  if (d.signInOn && !draftValid(d.signIn)) return { field: 'signIn' }
  const url = normalizeLoreServer(d.url)
  if (!url) return { field: 'url' }
  const taken = others.find(s => s.url === url && s.id !== self)
  return taken ? { field: 'url', taken: taken.name } : null
}
