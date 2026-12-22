/**
 * What a simulated persona answers to an Orchestrator job (`utils/orchestration.ts` writes the prompts): a plausible
 * reply with the block the job asks for, so a whole run plays through in the browser preview (`utils/mockAgent.ts`)
 * and in the engine's tests. Plain TypeScript, no Vue: runnable in Node. Reviews ask for changes in their first round
 * and approve after; the completion check finds the goal met. A message from the person keeps the plan, unless it
 * says "phase": then a phase for it is added after the others. A plan carries each phase's task graph whenever its prompt
 * asks for one (with Plan first on or off), and a positive check carries the final summary whenever its reply format
 * offers that field, so the preview and the tests exercise the turns both save.
 */

import { MAX_GENERATED } from './orchestration.ts'

/** The kind of job a prompt is, read from its wording. */
export type MockJob = 'plan' | 'assign' | 'work' | 'build' | 'review' | 'fix' | 'check' | 'wrap' | 'steer' | 'team' | 'repair' | 'earlyReview' | null

export function mockJobOf(prompt: string): MockJob {
  if (/^Your last reply had no `mango-[\w-]+` block/m.test(prompt)) return 'repair'
  if (/^Design specialist reviewers/m.test(prompt)) return 'team'
  if (/^Design a team of AI agents/m.test(prompt)) return 'team'
  if (/^Plan the work for the team's goal/m.test(prompt)) return 'plan'
  if (/^Split this phase into tasks for the workers/m.test(prompt)) return 'assign'
  if (/^Your task: /m.test(prompt)) return 'work'
  if (/^Review the completed worker reports/m.test(prompt)) return 'earlyReview'
  if (/^Review phase /m.test(prompt)) return 'review'
  if (/^The reviewers asked for changes/m.test(prompt)) return 'fix'
  if (/^The person who set the goal sent the team/m.test(prompt)) return 'steer'
  if (/^Every planned phase is done/m.test(prompt)) return 'check'
  if (/^The work is finished/m.test(prompt)) return 'wrap'
  if (/^Finish the whole phase/m.test(prompt)) return 'build'
  return null
}

const fence = (tag: string, v: unknown) => `\`\`\`${tag}\n${JSON.stringify(v, null, 2)}\n\`\`\``

/** The block alone, for the tag a repair prompt names. */
function blockFor(tag: string, prompt: string): string {
  switch (tag) {
    case 'mango-plan': if (asksForTasks(prompt)) return fence(tag, {
      ...(prompt.includes('"issueTitle"') ? { issueTitle: 'feat(app): build the first working release' } : {}),
      phases: PHASES.map((p, i) => ({ ...p, tasks: [
        { key: 'logic', title: 'Data model', brief: p.goal, writes: [`src/phase-${i}/data.ts`] },
        { key: 'view', title: 'Interface', brief: p.goal, writes: [`src/phase-${i}/view.ts`] },
        { key: 'test', title: 'Validation', brief: p.checks.join(' '), dependsOn: ['logic', 'view'], writes: [`tests/phase-${i}.ts`] },
      ].slice(0, Number(/You have (\d+) worker slots/.exec(prompt)?.[1] ?? 3)) })),
    })
    return fence(tag, prompt.includes('"issueTitle"')
      ? { issueTitle: 'feat(app): build the first working release', phases: PHASES }
      : { phases: PHASES.map(({ title, goal }) => ({ title, goal })) })
    case 'mango-tasks': return fence(tag, { tasks: tasksFor(prompt) })
    case 'mango-review': return fence(tag, { verdict: 'approve', summary: 'Looks right now.', findings: [], fixed: [] })
    case 'mango-check': return fence(tag, checkFor(prompt))
    case 'mango-steer': return fence(tag, steerFor(prompt))
    case 'mango-team': if (prompt.includes('Design specialist reviewers')) {
      const n = Math.min(11, Number(/Make (\d+) reviewers/.exec(prompt)?.[1] ?? 2))
      const names = ['Accessibility', 'Quality', 'Reliability', 'Performance', 'Security', 'Localization', 'Architecture', 'Usability', 'Data', 'Compatibility', 'Documentation']
      return fence(tag, { personas: names.slice(0, n).map(name => ({ role: 'reviewer', name, focus: name, brief: 'Check the proposed work for ' + name.toLowerCase() + ' risks.' })) })
    }
    return fence(tag, { personas: teamFor(prompt) })
    default: return ''
  }
}

/** A plan prompt that wants each phase's tasks in the plan (a `tasks` array), so no separate split turn is needed. */
export const asksForTasks = (prompt: string) => /Include tasks for each phase|\btasks array\b/.test(prompt)

/** What the simulated lead writes as the run's final summary, in a check or in the wrap-up turn. */
export const MOCK_SUMMARY = 'The team built the sample app in the preview. Run it with `pnpm dev`. Tests and reviews were simulated. Limitations include unverified real-world behavior.'

/** A positive check; with the final summary when the prompt's reply format has that field. */
function checkFor(prompt: string): { complete: true; phases: []; summary?: string } {
  return /"(?:finalSummary|summary)"/.test(prompt)
    ? { complete: true, phases: [], summary: MOCK_SUMMARY + ' This is a mock run. No commands were executed.' }
    : { complete: true, phases: [] }
}

const PHASES = [
  { title: 'Foundation', goal: 'Project skeleton, data model and storage, with the first screen showing real data.', issueTitle: 'feat(data): show stored records', checks: ['A saved record survives a reload.'] },
  { title: 'Core features', goal: 'The main workflows of the goal, end to end, with validation and error states.', issueTitle: 'feat(editor): validate changes before saving', checks: ['Invalid input shows a field error.', 'Saving valid changes updates the list.'] },
  { title: 'Polish and edge cases', goal: 'Empty, loading and error states, keyboard use, and the less common paths.', issueTitle: 'fix(ui): handle empty and error states', checks: ['Tab reaches the retry button after a failed load.'] },
  { title: 'Release readiness', goal: 'Tests for the important logic, a clean build, and a README on how to run it.', issueTitle: 'test: verify the release build', checks: ['The documented commands build and test a fresh checkout.'] },
]

/** The answer to the person's messages: the plan as it is, plus a phase for them when they mention one. */
function steerFor(prompt: string): { change: boolean; phases?: Array<{ title: string; goal?: string }> } {
  const said = (prompt.split(/^The person who set the goal sent the team[^\n]*\n\n/m)[1] ?? '').split(/\n\nThe plan:|\n\nYou start this/)[0]!.trim()
  if (!/phase/i.test(said.replace(/"phase"\s*:/g, ''))) return { change: false }
  const open = [...prompt.matchAll(/^- \d+\. (.+) \((now|next|open)\)$/gm)].map(m => ({ title: m[1]! }))
  const words = said.replace(/\s+/g, ' ').slice(0, 60)
  const github = prompt.includes('"issueTitle"') ? { issueTitle: 'feat: add the requested change', checks: ['The added workflow works end to end.'] } : {}
  return { change: true, phases: [...open, { ...github, title: 'What you asked for', goal: `As the person asked: ${words}` }] }
}

/** The workers a task split prompt lists ("- Name: focus"), each given one task. */
function tasksFor(prompt: string): Array<{ persona: string; title: string; brief: string }> {
  const after = prompt.split(/^Split this phase into tasks for the workers:\n/m)[1] ?? ''
  const names = after.split('\n\n')[0]!.split('\n').map(l => /^- (.+?)(?::\s.*)?$/.exec(l)?.[1]?.trim()).filter((x): x is string => !!x)
  const phase = /^Phase \d+ of \d+: (.+)$/m.exec(prompt)?.[1] ?? 'this phase'
  const parts = ['Data and server side', 'Interface', 'Tests and checks', 'Docs and wiring']
  return names.slice(0, 4).map((persona, i) => ({
    persona,
    ...(prompt.includes('Mango assigns') ? { key: 'part-' + i, writes: ['src/part' + i + '.ts'] } : {}),
    title: `${parts[i % parts.length]} of ${phase.toLowerCase()}`,
    brief: `Build the ${parts[i % parts.length]!.toLowerCase()} part of ${phase.toLowerCase()}. Own only those files, follow the conventions in the code, and run the checks before you report.`,
  }))
}

/** A team that fits the description loosely: a lead, a builder or two, and reviewers for what it mentions. */
function teamFor(prompt: string): Array<{ name: string; role: string; focus: string; brief: string }> {
  const desc = (prompt.split(/^What to build:\n/m)[1] ?? '').split(/\n\nMake \d+/)[0]!.toLowerCase()
  const n = Math.max(1, Math.min(MAX_GENERATED, Number(/^Make (\d+) persona/m.exec(prompt)?.[1] ?? 4)))
  const team = [
    { name: 'Lead', role: 'lead', focus: 'Plans the phases, integrates the work and owns the result', brief: 'You plan the work in phases and integrate what the builders deliver. You run the build and the tests before you call a phase done. You fix what reviewers find.' },
    { name: 'Builder', role: 'worker', focus: 'Implements the tasks it is given', brief: 'You implement the task you are given completely. You follow the conventions in the code. You run the checks before you report.' },
  ]
  const add = (name: string, focus: string, brief: string) => team.push({ name, role: 'reviewer', focus, brief })
  if (/web|ui|app|screen|page|dashboard|interface/.test(desc)) add('Interface reviewer', 'Whether the screens are clear and consistent', 'You review the interface as a user would. You check flows, empty and error states, and wording. Only something a user cannot get past is a blocker.')
  if (/pay|invoice|account|bank|money|tax|vat|price/.test(desc)) add('Finance expert', 'Whether the numbers and rules are right', 'You review the calculations and rules of the field. Wrong amounts are blockers. Missing common workflows are major.')
  if (/login|auth|user|password|secure|privacy|api/.test(desc)) add('Security reviewer', 'Authentication, input handling and secrets', 'You look for missing checks, unsafe input handling and secrets in the code. Anything exploitable is a blocker.')
  add('QA', 'Whether it works and is tested', 'You run the tests and the app and try the main paths and the edge cases. A feature that does not work is a blocker.')
  if (n > team.length) team.splice(2, 0, { name: 'Second builder', role: 'worker', focus: 'Implements the tasks it is given', brief: 'You implement the task you are given completely, in your own files. You run the checks before you report.' })
  return team.slice(0, n)
}

/** The reply to a team job; null when the prompt is none (the plain simulated reply then). */
export function mockTeamReply(prompt: string): string | null {
  const job = mockJobOf(prompt)
  const mock = 'This is a **mock reply** from Mango’s preview agent: nothing ran.'
  switch (job) {
    case 'repair': {
      const tag = /`(mango-[\w-]+)`/.exec(prompt)?.[1] ?? ''
      return blockFor(tag, prompt)
    }
    case 'team':
      return `A team for that, with a reviewer for each risk the description raises.\n\n${blockFor('mango-team', prompt)}`
    case 'earlyReview': return 'Check the reported data contract during integration. Prepare separate UI and storage checks for the next phase.'
    case 'plan':
      return `I looked at the project: a fresh folder with the usual tooling. Four phases, each leaving it working.\n\n${mock}\n\n${blockFor('mango-plan', prompt)}`
    case 'assign':
      return `Split by area so nobody edits the same files.\n\n${blockFor('mango-tasks', prompt)}`
    case 'work': {
      const task = /^Your task: (.+)$/m.exec(prompt)?.[1] ?? 'the task'
      const shot = task.startsWith('Interface of ') ? '\n\n' + fence('mango-screenshot', { path: 'public/changes-panel.png', caption: 'Simulated interface preview' }) : ''
      return `Done: ${task}.\n\n- Changed the files in my area and added tests for them\n- \`pnpm test\` passes\n\nNothing left open. ${mock}${shot}`
    }
    case 'build': {
      const phase = /^Phase \d+ of \d+: (.+)$/m.exec(prompt)?.[1] ?? 'The phase'
      const shot = phase === 'Foundation' ? '\n\n' + fence('mango-screenshot', { path: 'public/changes-panel.png', caption: 'Simulated image preview' }) : ''
      return `${phase} is built and integrated: the build is clean and the tests pass. Try it with \`pnpm dev\`. Known gap: none. ${mock}${shot}`
    }
    case 'review': {
      if (/^This is round \d+/m.test(prompt)) {
        const fixed = [...prompt.matchAll(/^- \[([\w-]+)\] /gm)].map(m => m[1])
        return `Checked the fixes in the code: they hold.\n\n${fence('mango-review', { verdict: 'approve', summary: 'The fixes are in and work.', findings: [], fixed })}`
      }
      const where = /^Phase \d+ of \d+: (.+)$/m.exec(prompt)?.[1] ?? 'phase'
      // The stricter the reviewer (its bar is in the prompt), the more it finds.
      const level = /Your bar is relaxed/.test(prompt) ? 1 : /Your bar is fair/.test(prompt) ? 2 : /Your bar is very strict/.test(prompt) ? 4 : /Your bar is relentless/.test(prompt) ? 5 : 3
      const all = [
        { severity: 'blocker', title: 'Input over 10,000 rows crashes the import', detail: 'The import reads everything into memory. Stream it and cap what one request takes.', where: 'src/import/read.ts:17' },
        { severity: 'major', title: 'No error state when saving fails', detail: 'A failed save leaves the form as if it worked. Show the error and keep the input.', where: 'src/forms/save.ts:42' },
        { severity: 'minor', title: 'Button label is vague', detail: '"Submit" should say what it does.', where: 'src/forms/Form.vue:18' },
        { severity: 'minor', title: 'No test for the empty list', detail: 'The empty state has no test that would catch a regression.', where: 'tests/list.test.ts' },
      ]
      const findings = level === 1 ? all.slice(2, 3) : level === 2 ? all.slice(1, 2) : level === 3 ? all.slice(1, 3) : level === 4 ? all.slice(1) : all
      return `${findings.length} thing${findings.length === 1 ? '' : 's'} to look at in this phase.\n\n${fence('mango-review', {
        verdict: level === 1 ? 'approve' : 'changes',
        summary: `Mostly right; ${where.toLowerCase()} misses an error state.`,
        findings,
        fixed: [],
      })}`
    }
    case 'fix': {
      const owner = /^Available workers and their work:\n- ([^:]+):/m.exec(prompt)?.[1]
      const save = /^- \[([\w-]+)\] major \(must fix\): No error state when saving fails/m.exec(prompt)?.[1]
      if (owner && save) return fence('mango-fixes', { tasks: [
        { persona: owner, findings: [save], files: ['src/forms/save.ts'], title: 'Fix failed saves', brief: 'Show the save error, preserve input and test a failed request.' },
      ] })
      const ids = [...prompt.matchAll(/^- \[([\w-]+)\] (\w+)(?: \(([\w ]+)\))?: (.+)$/gm)].map(m => `${m[1]}: ${m[3] === 'optional' ? 'done, it was cheap' : 'fixed, with a test'}.`)
      return `${ids.join('\n') || 'Nothing open to fix.'}\n\nThe build and the tests pass again. ${mock}`
    }
    case 'steer': {
      const answer = steerFor(prompt)
      return `${answer.change ? 'Understood: I added a phase for it after the others; the rest of the plan stays.' : 'Understood: the plan stays as it is, and the next jobs follow your message.'} ${mock}\n\n${fence('mango-steer', answer)}`
    }
    case 'check':
      return `Built it, ran the tests and tried the main paths: the goal is met.\n\n${fence('mango-check', checkFor(prompt))}`
    case 'wrap':
      return `${MOCK_SUMMARY}\n\n${mock}`
    default:
      return null
  }
}
