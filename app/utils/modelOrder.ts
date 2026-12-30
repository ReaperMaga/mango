/**
 * The order of model lists: the newest first. A CLI that says when its models came out is taken at its word;
 * elsewhere the version in a model's name decides.
 *
 * Plain TypeScript: the adapters use it, so it runs in Node, in the app and on the phone.
 */
import { modelTitle } from './modelNames.ts'

/** Compares versions number by number: 5.10 is above 5.9, and 5.1 above 5. Positive when `a` is the higher one. */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1)
    if (d) return d
  }
  return 0
}

/**
 * The version in a model's id, else in its label: `gpt-6.1-sol` is 6.1, `claude-haiku-4-5-20251001` is 4.5 and `opus`,
 * shown as "Opus 5.6", is 5.6. A date, a size (`120b`) or a context window (`1m`) is none.
 */
export function versionOf({ id, label }: { id: string; label: string }): number[] | null {
  for (const text of [modelTitle(id), label]) {
    const m = /(?<!\d|\d\.)\d{1,2}(?:\.\d{1,2})*(?!\d|[bm]\b)/i.exec(text)
    if (m) return m[0].split('.').map(Number)
  }
  return null
}

/** The highest version first. Equal ones, and those without a version (last), keep their order. */
export function byVersion(a: { id: string; label: string }, b: { id: string; label: string }): number {
  return compareVersions(versionOf(b) ?? [], versionOf(a) ?? [])
}

/** A name in its words and its numbers, however they are joined: "GLM-5.3-Flash" and "GLM 5.3 Flash" are the same. */
const parts = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, ' ').match(/\d+(?:\.\d+)*|\D+/g) ?? []

/** Families by the alphabet, the highest version of each first: GLM 5.4, GLM 5.3, GLM 5.3 Flash, Kimi K3.1. */
export function byFamily(a: string, b: string): number {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i]
    const q = y[i]
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    const numbers = /^\d/.test(p) && /^\d/.test(q)
    const d = numbers ? compareVersions(q.split('.').map(Number), p.split('.').map(Number)) : p.localeCompare(q, 'en')
    if (d) return d
  }
  return 0
}

const day = (released: number | undefined) => (released ? Math.floor(released / 86_400_000) : 0)

/** The latest release first (ms), those of one day by family. Models without a date come after those with one. */
export function byRelease(a: { label: string; released?: number }, b: { label: string; released?: number }): number {
  return day(b.released) - day(a.released) || byFamily(a.label, b.label)
}
