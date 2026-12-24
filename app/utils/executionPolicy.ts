import type { ExecutionPolicy, Orchestration, Phase, PhaseDelivery } from '../types/orchestration.ts'
import { restoreCiWait } from './runCi.ts'

// Accept a whole instruction or a list of known actions. A conditional suffix,
// example or unrecognized clause must not grant partial permission to publish.
function germanWorkflow(line: string): Partial<ExecutionPolicy> | undefined {
  const normalized = line.toLowerCase().replace(/\s+/g, ' ').replace(/^bitte /, '')
  const request = normalized.replace(/^(?:ich (?:will|möchte)(?: auch noch)?,? dass? wir |alles soll )/, '')
  const passive = request !== normalized
  if (/^(?:nicht|niemals|nie) (?:committen (?:und|oder) pushen|pushen (?:und|oder) committen)$/.test(request)) {
    return { commit: false, push: false }
  }
  const rules: Partial<ExecutionPolicy> = {}
  for (const part of request.split(/,(?! bevor ) *(?:aber )?| und (?:dann )?/)) {
    const action = passive ? part.replace(/ erstellt (?:wird|werden)$/, ' erstellen') : part.replace(/^erstelle (.+)$/, '$1 erstellen')
    if (/^(?:immer )?(?:ein(?:en)? )?(?:prs?|pull[ -]requests?) erstellen$/.test(action)) rules.pullRequests = true
    else if (/^(?:github[ -])?issues erstellen$/.test(action)) rules.issues = true
    else if (/^in issues unterteilt werden(?:,? bevor es (?:ge)?committ?(?:ed|et) wird)?$/.test(action)) {
      rules.issues = true
      rules.taskIssues = true
    } else if (action === 'committen' || (passive && /^(?:ge)?committ?(?:ed|et) werden$/.test(action))) rules.commit = true
    else if (action === 'pushen' || (passive && /^gepush(?:t|ed) werden$/.test(action))) rules.push = true
    else if (/^(?:nicht|niemals|nie) direkt (?:auf|nach) (?:main|master) pushen$/.test(action)) rules.branches = true
    else if (/^(?:nicht|niemals|nie) (?:automatisch )?pushen$/.test(action)) rules.push = false
    else if (/^(?:nicht|niemals|nie) (?:automatisch )?committen$/.test(action)) rules.commit = false
    else return
  }
  return rules
}

// Only the person's goal and messages enter this parser. Never infer permission
// to publish from a plan, an issue body, a persona brief or an agent reply.
export function instructions(text: string): Partial<ExecutionPolicy> {
  const out: Partial<ExecutionPolicy> = {}
  const clauses = text.replace(/’/g, "'").replace(/[`*]/g, '').split(/[;!\n]|\.(?:\s|$)|(?:,|\band\b|\bbut\b)\s*(?=(?:never|do not|don't|always|no |disable|enable|create |open |require ))/i)
  for (const raw of clauses) {
    const line = raw.trim().replace(/^[-#>\d.)\s]+/, '')
    if (!line || line.endsWith('?')) continue
    const german = germanWorkflow(line)
    if (german) { Object.assign(out, german); continue }
    const no = /\b(?:no|not|never|without|avoid|don't|disable[ds]?|forbid(?:den)?|prohibit(?:ed)?|off|false)\b/i.test(line)
    const command = line.replace(/^(?:(?:please|always|also|then|and|automatically|you must|you should|enable|disable|never|do not|don't|no)\s+)+/i, '')
    // A reference to a product feature (e.g. "show all open PRs") grants no write permission.
    const pr = /\b(?:pull[ -]requests?|prs?)\b/i
    if (!no && pr.test(line) && (
      /^(?:create|open|make|use|require|submit|raise|file) (?:a |one |new |github |individual |separate )*(?:pull[ -]requests?|prs?)\b/i.test(command) ||
      /\b(?:pull[ -]requests?|prs?) (?:are |is )?(?:required|mandatory|only|for (?:each|every))\b|\b(?:via|through|as) (?:a |individual |separate )?(?:pull requests?|prs?)\b/i.test(line)
    )) out.pullRequests = true
    if (!no && (/^(?:create|open|use|file|require|make) (?:a |an |one |new |individual |separate |github )*issues?\b/i.test(command) ||
        /\b(?:individual issues|separate issues|issues? (?:are |is )?(?:required|mandatory|first|before|per|for each))\b/i.test(line))) out.issues = true
    if (!no && /\b(?:individual issues|separate issues|issue (?:per|for (?:each|every)) task)\b/i.test(line)) out.taskIssues = true
    const direct = /\b(?:direct(?:ly)?|(?:push|commit)\w* (?:to|on) (?:the )?(?:main|master|default|protected))\b/i.test(line)
    if ((direct && no) || /\b(?:dedicated|feature|new|separate|own) branch(?:es)?\b/i.test(line)) out.branches = true
    if (!direct && !/\bbefore (?:you )?commit/i.test(line)) {
      if (/^(?:auto(?:matic)?[ -]?)?commits?\b/i.test(command)) out.commit = !no
      if (/^(?:commit (?:and|or|&) )?(?:auto(?:matic)?[ -]?)?push(?:es)?\b/i.test(command) && (no || !/^push (?:notifications?|messages?)\b/i.test(command))) out.push = !no
    }
    if (no && !direct && /\bpush(?:es)?\b/i.test(command)) out.push = false
    if (no && /\b(?:auto[ -]?)?merg(?:e|ing)\b/i.test(line)) out.merge = false
    else if (/^(?:(?:please |always )?(?:enable )?auto(?:matic)?[ -]?merg(?:e|ing)(?: (?:is )?(?:enabled|on))?|automatically merge(?: (?:the )?(?:prs?|pull requests?))?|merge (?:the )?(?:prs?|pull requests?) automatically)$/i.test(line)) out.merge = true
    if (!no && /\b(?:(?:require|must pass|run|pass) (?:all )?(?:ci|checks|tests|validation)|(?:tests|checks|ci|validation) (?:are |is )?(?:required|must pass))\b/i.test(line)) {
      if (/\b(?:ci|github checks)\b/i.test(line)) out.ci = true
      else out.validation = true
    }
    if (!no && /\b(?:(?:require|mandatory) (?:a |code )*(?:review|approval)|(?:reviews?|approval) (?:is |are )?(?:required|must pass))\b/i.test(line)) out.review = true
    const base = /\b(?:base branch|branch (?:off|from)|base (?:prs? )?on)[:= ]+([\w./-]+)/i.exec(line)?.[1]
    if (base && !no) { out.base = base; out.branches = true }
    const repo = /^(?:repo(?:sitory)?|github repo(?:sitory)?)\s*[:=]\s*(?:https:\/\/github.com\/)?([\w.-]+\/[\w.-]+)\/?$/i.exec(line)?.[1]
    if (repo) out.repo = repo
  }
  return out
}

export function preparePolicy(o: Orchestration, message?: string) {
  const prior = o.policy
  const overrides = message ? instructions(message) : {}
  const original = prior?.original ?? o.goal
  const rules = prior ?? instructions(original)
  const p: ExecutionPolicy = {
    original, issues: false, branches: false, pullRequests: false, merge: false,
    validation: false, ci: false, review: false, ...rules, ...overrides,
  }
  if (p.taskIssues) p.issues = true
  if (p.merge) p.pullRequests = true
  if (p.pullRequests) {
    p.issues = true
    p.branches = true
    p.push ??= true
  }
  if (p.push) p.branches = true
  // Asking for delivery again is a new try; anything else said leaves it given up.
  if (['issues', 'branches', 'pullRequests', 'push', 'merge', 'validation', 'ci', 'review'].some(k => overrides[k as keyof ExecutionPolicy] === true)) delete p.dropped
  const was = managed(o)
  const branched = !!prior && !prior.dropped && (prior.branches || prior.push === true)
  o.policy = p
  // Asked for while the run is on its way: what was worked on until then has no branch of its own. It joins the next one.
  if (message && managed(o) && (!was || !branched && (p.branches || p.push))) {
    for (const phase of o.phases) {
      if (phase.status === 'pending' && phase.startedAt === undefined || phase.delivery?.branch.startsWith('feat/mango-')) continue
      delete phase.delivery
      phase.undelivered = true
    }
  }
  if (p.commit !== undefined) o.settings.commit = p.commit
  if (p.issues) o.tracker ??= { kind: 'github' }
  if (o.tracker && p.push !== undefined) {
    if (p.push) o.tracker.push = true
    else delete o.tracker.push
  }
  // Managed phases publish a pinned commit. Never replay a legacy HEAD push.
  if (o.tracker && (managed(o) || p.dropped !== undefined || !o.settings.commit || p.push === false)) delete o.tracker.pushPending
}

export function restorePolicy(o: Orchestration, value: unknown) {
  const x = value as Record<string, unknown> | null
  if (o.status === 'draft') {
    // A phone hands the coordinator a draft. Reparse its goal, retaining only the
    // explicit PR switch and repository binding for that exact goal.
    if (o.settings.where === 'environment' && x?.original === o.goal) {
      preparePolicy(o)
      if (x.pullRequests === true) o.policy!.pullRequests = true
      if (typeof x.origin === 'string') o.policy!.origin = x.origin.slice(0, 200)
      preparePolicy(o)
    }
    return
  }
  if (x && typeof x.original === 'string') {
    const original = x.original.slice(0, 20000)
    const p = { original, issues: false, branches: false, pullRequests: false, merge: false, validation: false, ci: false, review: false, ...instructions(original) }
    for (const k of ['issues', 'taskIssues', 'branches', 'pullRequests', 'commit', 'push', 'merge', 'validation', 'ci', 'review'] as const) {
      if (typeof x[k] === 'boolean') p[k] = x[k]
    }
    for (const k of ['base', 'repo', 'origin'] as const) if (typeof x[k] === 'string') p[k] = x[k].slice(0, 200)
    if (typeof x.dropped === 'string') (p as ExecutionPolicy).dropped = x.dropped.slice(0, 500)
    o.policy = p
  }
  preparePolicy(o)
  if (!x || typeof x.original !== 'string') for (const m of o.messages ?? []) if (!m.sender && !m.batch) preparePolicy(o, m.text)
}

/**
 * Whether Mango delivers the work itself and verifies every step of it. Asking it not to push, or saying who commits, asks
 * for no delivery: those are settings of an ordinary run (`settings.commit`, the rule in `systemPromptFor`).
 */
export function managed(o: Orchestration) {
  const p = o.policy
  return !!p && p.dropped === undefined && (p.issues || p.branches || p.pullRequests || p.review || p.validation || p.ci || p.push === true || !!p.repo)
}

export function needsRepository(o: Orchestration) {
  return !!(o.tracker || o.policy?.push || o.policy?.ci || o.policy?.repo)
}

export function runRepository(o: Orchestration) {
  return o.tracker?.repo ?? o.policy?.origin
}

export function pinRepository(o: Orchestration, repo: string) {
  if (o.tracker) o.tracker.repo ??= repo
  else if (o.policy) o.policy.origin ??= repo
}

export function automaticPush(o: Orchestration) {
  return o.policy?.dropped === undefined && (o.policy?.push ?? !!o.tracker?.push)
}

export function policyPrompt(o: Orchestration, phase?: Phase) {
  const p = o.policy
  if (!p) return ''
  if (p.dropped !== undefined) return 'Mango stopped delivering this run through GitHub: ' + p.dropped +
    '\nGo on in the current checkout. Never push, merge, or manage issues or pull requests yourself, and leave the person\'s uncommitted changes alone.'
  if (!managed(o)) return /(?:AGENTS\.md|repository (?:instructions|rules|conventions))/i.test(p.original)
    ? 'Original repository instructions (later messages take precedence):\n' + p.original : ''
  const d = phase?.delivery
  return [
    'Run requirements (apply to every task and fix, even after a context reset).',
    'Original instructions (later messages take precedence):\n' + p.original,
    p.issues ? 'Plan one independent work item per phase. Mango creates and verifies its GitHub issue before work.' : '',
    phase?.issue ? 'Phase issue #' + phase.issue.number + '.' : '',
    ...(phase?.tasks ?? []).flatMap(t => t.issue ? ['Task #' + t.issue.number + ': ' + t.title] : []),
    d ? 'Stay on ' + d.branch + ' in ' + (runRepository(o) ?? 'this project') + '. Base: ' + d.base + '.' : '',
    d?.integrating ? 'Inspect the commits since ' + (d.head ?? d.start) + ' before integration. If a previous attempt already committed this work, verify it and report it without duplicating the commit.' : '',
    'Never switch branches, push, merge, or manage issues or PRs yourself. Mango handles publication.',
    p.pullRequests ? 'Every phase requires its own pull request including all fixes. Never push directly to the default or a protected branch.' : '',
    'Automatic commit by lead: ' + o.settings.commit + '. Automatic push: ' + automaticPush(o) + '. Automatic merge: ' + p.merge + '.',
    'Reviewers must explicitly verify every fix by ID. No unresolved findings are acceptable.',
    p.validation ? 'Run the required checks and report their actual results.' : '',
    p.ci ? 'GitHub checks must succeed on the submitted commit.' : '',
  ].filter(Boolean).join('\n')
}

export const sha = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s)
export const workflowRef = (s: unknown): s is string => typeof s === 'string' && /^[\w][\w./-]{0,199}$/.test(s) && !s.includes('..') && !s.endsWith('/')

export function restoreDelivery(value: unknown): PhaseDelivery | undefined {
  const d = value as PhaseDelivery | undefined
  if (!d || !workflowRef(d.branch) || !workflowRef(d.base) || !sha(d.start)) return
  const out: PhaseDelivery = { branch: d.branch, base: d.base, start: d.start }
  if (d.integrating === 'build' || d.integrating === 'fix') out.integrating = d.integrating
  if (sha(d.head)) out.head = d.head
  if (sha(d.pushed)) out.pushed = d.pushed
  if (sha(d.ciPassedHead) && d.ciPassedHead === out.head) out.ciPassedHead = d.ciPassedHead
  if (d.pull && Number.isSafeInteger(d.pull.number) && d.pull.number > 0 && typeof d.pull.url === 'string' && /^https:\/\/[^\s]+\/pull\/\d+$/.test(d.pull.url)) {
    out.pull = { number: d.pull.number, url: d.pull.url.slice(0, 500) }
  }
  // The deadline survives a reload, so a restart never extends a wait.
  const ci = restoreCiWait(d.ci)
  if (ci) out.ci = ci
  if (typeof d.validation === 'string') out.validation = d.validation.trim().slice(0, 1000)
  if (d.merged === true) out.merged = true
  if (d.round !== undefined && Number.isInteger(d.round) && d.round >= 0 && d.round <= 5) out.round = d.round
  return out
}
