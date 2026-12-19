import test from 'node:test'
import assert from 'node:assert/strict'
import type { Finding, Review } from '../app/types/orchestration.ts'
import { findingCounts, groupFindings } from '../app/utils/reviewFindings.ts'

function review(persona: string, title: string, fields: Partial<Finding> = {}): Review {
  return { persona, verdict: 'changes', summary: '', at: 1,
    findings: [{ id: persona, title, detail: persona, severity: 'major', status: 'open', ...fields }] }
}

test('one row retains the evidence, highest severity and outstanding status without mutating reviews', () => {
  const reviews = [
    review('ui', 'Verlorene Parkbestätigung ermöglicht Doppelverkauf', { status: 'fixed' }),
    review('audit', 'Verlorene Parkbestätigung ermöglicht Doppelverkauf.', { severity: 'blocker', status: 'deferred' }),
    review('offline', 'verlorene  parkbestätigung ermöglicht Doppelverkauf'),
    review('ui2', 'Other issue', { status: 'fixed' }),
  ]
  const original = structuredClone(reviews)
  const groups = groupFindings({ reviews })
  assert.deepEqual(findingCounts(groups), { issues: 2, reports: 4, open: 1, deferred: 0, fixed: 1 })
  assert.equal(groups[0]!.severity, 'blocker')
  assert.deepEqual(groups[0]!.reports.map(r => [r.persona, r.finding.detail]), [['ui', 'ui'], ['audit', 'audit'], ['offline', 'offline']])
  assert.deepEqual(reviews, original)
  reviews[2]!.findings[0]!.status = 'fixed'
  assert.equal(groupFindings({ reviews })[0]!.status, 'deferred')
})

test('matches paraphrases, with stronger evidence required when the location is unknown', () => {
  for (const [a, b, where] of [
    ['Doppeltipp legt ungewollt einen Artikel in die nächste Bestellung', 'Doppeltipp fügt der nächsten Bestellung einen Artikel hinzu'],
    ['Bestätigte Kartenzahlung kann verloren gehen', 'Bestätigte Kartenzahlung geht bei Journalfehler verloren'],
    ['Storno vermerkt unbestätigte Kartenerstattung als bestätigt', 'Storno verbucht ungeprüfte Kartenerstattung als bestätigt'],
    ['Fehlende Zahlungsdaten werden als bestätigtes Bargeld rekonstruiert', 'Fehlende Zahlungsdaten werden als Barzahlung interpretiert', 'journal.ts:81'],
  ] as const) {
    assert.equal(groupFindings({ reviews: [review('a', a, { where }), review('b', b, { where })] }).length, 1)
  }
})

test('a shared file, different numbers or one reviewer raising separate findings do not suffice', () => {
  const a = review('a', 'Wrong rate for 5 percent', { where: 'a.ts:4' })
  const b = review('b', 'Wrong rate for 5 percent', { where: 'b.ts:4' })
  const c = review('c', 'Wrong rate for 6 percent', { where: 'a.ts:4' })
  const d = review('d', 'No confirmation dialog', { where: 'a.ts:4' })
  a.findings.push({ ...a.findings[0]!, id: 'another' })
  assert.equal(groupFindings({ reviews: [a, b, c, d] }).length, 5)
  assert.deepEqual(groupFindings({ reviews: [] }), [])
})
