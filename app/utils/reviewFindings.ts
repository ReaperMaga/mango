import type { Finding, ReviewRound } from '../types/orchestration.ts'

/** A display-only group. The engine still tracks every report by its original id. */
export interface FindingGroup {
  id: string
  title: string
  severity: Finding['severity']
  status: Finding['status']
  reports: { persona: string; finding: Finding }[]
}

const severity = { blocker: 3, major: 2, minor: 1 }
const status = { open: 3, deferred: 2, fixed: 1 }

function signature(f: Finding) {
  const title = f.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '')
  const words = new Set(title.match(/[\p{L}\p{N}]{4,}/gu))
  // Within-word trigrams tolerate changes in word order and inflection.
  const grams = new Set<string>()
  for (const word of words) {
    for (let i = 0; i <= word.length - 3; i++) grams.add(word.slice(i, i + 3))
  }
  const where = f.where?.trim().replaceAll('\\', '/')
  const path = where?.replace(/:\d+(?::\d+)?$/, '')
  return { title, words, grams, where, path, numbers: title.match(/\p{N}+/gu)?.join(' ') }
}

function shared(a: Set<string>, b: Set<string>) {
  let count = 0
  for (const item of a) if (b.has(item)) count++
  return count
}

function matches(a: ReturnType<typeof signature>, b: ReturnType<typeof signature>) {
  if (a.path && b.path && a.path !== b.path) return false
  if (a.title && a.title === b.title) return true
  if (a.numbers !== b.numbers) return false
  const sameLine = a.where && a.where !== a.path && a.where === b.where
  if (shared(a.words, b.words) < (sameLine ? 2 : 3)) return false
  const dice = 2 * shared(a.grams, b.grams) / (a.grams.size + b.grams.size)
  return dice >= (sameLine ? 0.55 : 0.7)
}

/** Only combine different reviewers in one round. Require every pair to match to avoid chaining unrelated issues. */
export function groupFindings(round: ReviewRound) {
  const groups: FindingGroup[] = []
  const keys = new Map<Finding, ReturnType<typeof signature>>()
  for (const { persona, findings } of round.reviews) {
    for (const finding of findings) {
      const key = signature(finding)
      keys.set(finding, key)
      const group = groups.find(g => g.reports.every(r => r.persona !== persona && matches(keys.get(r.finding)!, key)))
      const { id, title, severity: level, status: state } = finding
      if (!group) {
        groups.push({ id, title, severity: level, status: state, reports: [{ persona, finding }] })
        continue
      }
      group.reports.push({ persona, finding })
      if (severity[level] > severity[group.severity]) {
        group.severity = level
        group.title = title
      }
      if (status[state] > status[group.status]) group.status = state
    }
  }
  return groups.sort((a, b) => severity[b.severity] - severity[a.severity])
}

export function findingCounts(groups: FindingGroup[]) {
  const counts = { issues: groups.length, reports: 0, open: 0, fixed: 0, deferred: 0 }
  for (const group of groups) {
    counts.reports += group.reports.length
    counts[group.status]++
  }
  return counts
}
