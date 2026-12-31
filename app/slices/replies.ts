/**
 * What an agent's reply says. Untrusted text: a reader never throws, keeps to `LIMITS`, and either gives what it read or a
 * reason the agent can act on (`why`, sent back once). Ids in the result are the run's own and always exist.
 */

import type { Check, CommandProposal, Finding, PlanQuestion, RuleHint, Slice, SliceRun } from '../types/slices.ts'
import type { StepKind } from './contract.ts'
import { freeId, LIMITS } from './contract.ts'
import {
  breakCircles, canChangeCheck, CHECKS_EVER, checkOf, clean, commandOf, commandProblem, isObject, isSettled, line, listOf, makeId, openFindings, sliceOf, str, visible,
} from './record.ts'

/* ---------- finding the block ---------- */

interface Block { info: string; body: string }

/** Fenced blocks in order. An unclosed last fence runs to the end. */
function fencedBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: Block[] = []
  let open: { fence: string; info: string; body: string[] } | null = null
  for (const line of lines) {
    if (!open) {
      const m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line)
      if (m) open = { fence: m[1]!, info: m[2]!.toLowerCase(), body: [] }
      continue
    }
    const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)
    if (close && close[1]![0] === open.fence[0] && close[1]!.length >= open.fence.length) {
      out.push({ info: open.info, body: open.body.join('\n') })
      open = null
    } else open.body.push(line)
  }
  if (open) out.push({ info: open.info, body: open.body.join('\n') })
  return out
}

/** JSON that forgives trailing commas, a BOM, comments and smart quotes around keys. Null when it is not JSON. */
function looseJson(src: string): unknown {
  const text = src.replace(/^﻿/, '').trim()
  if (!text) return null
  try { return JSON.parse(text) } catch { /* try harder */ }
  // Outside strings: comments go, smart quotes become plain ones; then trailing commas go.
  const pass = (src: string, outside: (c: string, i: number, src: string) => [string, number]) => {
    let out = ''
    let inString = false
    for (let i = 0; i < src.length; i++) {
      const c = src[i]!
      if (inString) {
        if (c === '\\') { out += c + (src[++i] ?? ''); continue }
        if (c === '"' || c === '”') { inString = false; out += '"'; continue }
        out += c
        continue
      }
      if (c === '"' || c === '“') { inString = true; out += '"'; continue }
      const [add, next] = outside(c, i, src)
      out += add
      i = next
    }
    return out
  }
  const uncommented = pass(text, (c, i, src) => {
    if (c === '/' && src[i + 1] === '/') { const end = src.indexOf('\n', i); return ['', end < 0 ? src.length : end - 1] }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); return ['', end < 0 ? src.length : end + 1] }
    return [c, i]
  })
  const out = pass(uncommented, (c, i, src) => {
    if (c !== ',') return [c, i]
    let j = i + 1
    while (j < src.length && /\s/.test(src[j]!)) j++
    return src[j] === '}' || src[j] === ']' ? ['', i] : [c, i]
  })
  try { return JSON.parse(out) } catch { return null }
}

/** Top-level `{...}` spans in prose, in order (braces inside strings ignored). */
function bareObjects(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = -1
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (depth > 0 && inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
      continue
    }
    if (depth > 0 && c === '"') { inString = true; continue }
    if (c === '{') { if (depth++ === 0) start = i }
    else if (c === '}' && depth > 0 && --depth === 0) out.push(text.slice(start, i + 1))
  }
  return out
}

/** A reply without its `mango-*` blocks: the prose a summary or report is made of. */
function proseOf(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let skipping: string | null = null
  for (const line of lines) {
    if (skipping) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)
      if (close && close[1]![0] === skipping[0] && close[1]!.length >= skipping.length) skipping = null
      continue
    }
    const m = /^\s*(`{3,}|~{3,})\s*(mango-[\w-]+)/i.exec(line)
    if (m) { skipping = m[1]!; continue }
    out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * A reply as a person reads it in its chat: its prose, and what its block says in sentences. The rest of the block stands
 * on the run's page. `live`: still being written, so a block that cannot be read yet is left away; later it is shown as it is.
 */
export function readable(text: string, live = false): string {
  const all = str(text)
  const block = fencedBlocks(all).findLast(b => /^mango-(plan|change|slice|review|last)$/.test(b.info))
  if (!block) return all
  const v = looseJson(block.body)
  const prose = proseOf(all)
  if (!isObject(v)) return live ? prose : all
  const words = ['say', 'summary', 'did', 'ask'].map(key => clean(v[key], LIMITS.said)).filter(w => w && !prose.includes(w))
  const found = listOf(v.findings).map(x => (isObject(x) ? sentence(x.title, LIMITS.checkText) : '')).filter(Boolean).map(title => `- ${title}`)
  return [prose, ...words, found.join('\n')].filter(Boolean).join('\n\n') || (live ? '' : all)
}

const BLOCKS: Partial<Record<StepKind, string>> = { plan: 'mango-plan', build: 'mango-slice', review: 'mango-review', last: 'mango-last' }

/** What goes back to an agent whose reply could not be used, in the same conversation. */
export function repairText(kind: StepKind, why: string): string {
  const tag = kind === 'plan' && why.includes('mango-change') ? 'mango-change' : BLOCKS[kind]
  return [
    'Mango could not use your reply:', why,
    `Send the whole \`\`\`${tag} block again with this put right: one JSON object, complete, as described before. Change nothing else, and do no other work for it.`,
  ].join('\n')
}

/**
 * The JSON of the last block with this tag, else the last object in the text that has one of the keys. A last block that
 * is broken is never made up for by an earlier one, which may be a draft.
 */
function readBlock(text: string, tag: string, keys: string[]): Read<Record<string, unknown>> {
  const blocks = fencedBlocks(str(text))
  const own = blocks.findLast(b => b.info === tag)
  if (own) {
    const value = looseJson(own.body)
    return isObject(value) ? { ok: true, value } : { ok: false, why: `- The \`\`\`${tag} block is not one valid JSON object. Inside strings, write line breaks as \\n and quotes as \\".` }
  }
  const fits = (v: unknown): v is Record<string, unknown> => isObject(v) && keys.some(k => Object.hasOwn(v, k))
  const others = [...blocks.filter(b => ['json', 'jsonc', 'json5', ''].includes(b.info)).map(b => b.body).reverse(), ...bareObjects(str(text)).reverse()]
  for (const body of others) {
    const value = looseJson(body)
    if (fits(value)) return { ok: true, value }
  }
  return { ok: false, why: `- There is no \`\`\`${tag} block in it.` }
}

/* ---------- reading checks and slices ---------- */

/** What is wrong with a reply, all of it at once, as far as it stays readable. */
class Problems {
  list: string[] = []
  add(text: string): void { if (!this.list.includes(text)) this.list.push(text) }
  get why(): string {
    const more = this.list.length - 10
    return [...this.list.slice(0, 10).map(x => `- ${x}`), ...(more > 0 ? [`- And ${more} more like these.`] : [])].join('\n')
  }
}
const result = <T>(problems: Problems, value: T): Read<T> => problems.list.length ? { ok: false, why: problems.why } : { ok: true, value }

/** Titles and sentences are shown as they are, so without the marks an agent sets around names. */
const plainly = (v: unknown): string => str(v).replace(/(`+)(?=\S)([^`\n]*?\S)\1/g, '$2').replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '$1')
const sentence = (v: unknown, max: number): string => line(plainly(v), max)

/** An id as somebody wrote it, for a sentence. */
const called = (v: unknown): string => `\`${line(v, 60).replaceAll('`', "'")}\``

/** Ids as the agent wrote them, and what they are called in the run. */
class Names {
  private readonly map = new Map<string, string>()
  private readonly taken: Set<string>
  private readonly prefix: string
  constructor(taken: Iterable<string>, prefix: string) {
    this.taken = new Set(taken)
    this.prefix = prefix
  }
  /** Kept when it may be and is free, else made from the text. */
  give(raw: unknown, text: string): string {
    const said = str(raw).trim()
    const id = freeId(said) && !this.taken.has(said) ? said : makeId(said && !this.taken.has(said) ? said : text, this.taken, this.prefix)
    this.taken.add(id)
    if (said && !this.map.has(said)) this.map.set(said, id)
    return id
  }
  /** What a reference means; undefined: nothing here is called that. */
  find(raw: unknown): string | undefined {
    const said = str(raw).trim()
    return this.map.get(said) ?? (this.taken.has(said) ? said : undefined)
  }
}

/** A command, or null; what is wrong with it goes to `problems` under its name. */
function readCommand(v: unknown, name: string, problems: Problems): string | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string') {
    problems.add(`\`${name}\` has to be a string.`)
    return null
  }
  const wrong = commandProblem(v)
  if (wrong && v.trim()) problems.add(`\`${name}\` ${wrong}.`)
  return wrong ? null : v.trim()
}

function readChecks(v: unknown, at: string, names: Names, problems: Problems, already: boolean): PlannedCheck[] {
  if (v !== undefined && v !== null && !Array.isArray(v)) problems.add(`\`${at}\` has to be a list.`)
  const out: PlannedCheck[] = []
  const seen = new Set<string>()
  listOf(v).forEach((x, i) => {
    const name = `${at}[${i}]`
    const text = isObject(x) ? sentence(x.text, LIMITS.checkText) : ''
    if (!isObject(x) || !text) return problems.add(`\`${name}\` needs a \`text\`: a sentence that is true or not.`)
    // The very same one twice is one.
    const key = JSON.stringify([str(x.id), text, x.command ?? null])
    if (seen.has(key)) return
    seen.add(key)
    const command = readCommand(x.command, `${name}.command`, problems)
    if (!command && !str(x.command).trim() && x.look !== true) problems.add(`\`${name}\` (${called(x.id ?? text)}) needs a \`command\` that proves it, or \`"look": true\` when only eyes can tell.`)
    out.push({ id: names.give(x.id, text), text, command, ...(already && x.already === true ? { already: true } : {}) })
  })
  return out
}

/** Ids another part of the reply or the run has. */
function references(v: unknown, slice: string, names: Names, what: 'check' | 'slice', problems: Problems): string[] {
  const list = typeof v === 'string' ? [v] : listOf(v)
  const out = new Set<string>()
  for (const x of list) {
    const id = names.find(x)
    if (id) out.add(id)
    else problems.add(what === 'check' ? `Slice ${called(slice)} names the check ${called(x)}, which is not in \`checks\`.` : `Slice ${called(slice)} comes after ${called(x)}, which is not in \`slices\`.`)
  }
  return [...out]
}

function readBrief(v: unknown, name: string, problems: Problems): string {
  const brief = clean(v, 1e6)
  if (brief.length > LIMITS.brief) problems.add(`\`${name}\` has ${brief.length} characters, and may have ${LIMITS.brief}. Say it shorter, or make two slices of it.`)
  return brief
}

function readSlices(v: unknown, at: string, checks: Names, names: Names, problems: Problems): PlannedSlice[] {
  if (v !== undefined && v !== null && !Array.isArray(v)) problems.add(`\`${at}\` has to be a list.`)
  const seen = new Set<string>()
  const found: { raw: Record<string, unknown>; slice: PlannedSlice }[] = []
  listOf(v).forEach((x, i) => {
    const title = isObject(x) ? sentence(x.title, LIMITS.title) : ''
    if (!isObject(x) || !title) return problems.add(`\`${at}[${i}]\` needs a \`title\`.`)
    const key = JSON.stringify(x)
    if (seen.has(key)) return
    seen.add(key)
    const brief = readBrief(x.brief, `${at}[${i}].brief`, problems)
    if (!brief) problems.add(`\`${at}[${i}]\` (${called(x.id ?? title)}) needs a \`brief\` for its builder.`)
    // Only for the eye: no reply is sent back for want of it.
    const brings = sentence(x.brings, LIMITS.brings)
    found.push({ raw: x, slice: { id: names.give(x.id, title), title, ...(brings ? { brings } : {}), brief, checks: [], after: [] } })
  })
  // Slices may come after one that stands further down.
  for (const { raw, slice } of found) {
    slice.checks = references(raw.checks, slice.id, checks, 'check', problems)
    slice.after = references(raw.after, slice.id, names, 'slice', problems).filter(id => id !== slice.id)
  }
  const slices = found.map(f => f.slice)
  breakCircles(slices)
  return slices
}

function needBuilders(checks: PlannedCheck[], named: Iterable<string>, problems: Problems): void {
  const all = new Set(named)
  for (const c of checks) if (!c.already && !all.has(c.id)) problems.add(`No slice names the check ${called(c.id)}. Add it to the \`checks\` of the slice that makes it true.`)
}
function atMost(n: number, max: number, what: string, problems: Problems): void {
  if (n > max) problems.add(`There are ${n} ${what}, and there may be ${max}.`)
}
export type Read<T> = { ok: true; value: T } | { ok: false; why: string }

export type PlannedCheck = Pick<Check, 'id' | 'text' | 'command' | 'already'>
export type PlannedSlice = Pick<Slice, 'id' | 'title' | 'brings' | 'brief' | 'checks' | 'after'>

/** A whole plan (`mango-plan`). */
export interface PlanReply {
  title: string
  said: string
  /** What it says to the person who wanted it changed. */
  answer?: string
  setup: string | null
  project: string[]
  checks: PlannedCheck[]
  slices: PlannedSlice[]
  questions: PlanQuestion[]
}
export function readPlan(text: string, run: SliceRun): Read<PlanReply> {
  const block = readBlock(text, 'mango-plan', ['slices', 'checks'])
  if (!block.ok) return block
  const v = block.value
  const problems = new Problems()
  const checkNames = new Names([], 'check')
  const sliceNames = new Names([], 'slice')
  const checks = readChecks(v.checks, 'checks', checkNames, problems, true)
  const slices = readSlices(v.slices, 'slices', checkNames, sliceNames, problems)
  if (!listOf(v.checks).length) problems.add('`checks` is empty: at least one thing has to be true when the goal is reached.')
  if (!listOf(v.slices).length) problems.add('`slices` is empty: at least one is needed.')
  atMost(checks.length, LIMITS.checks, '`checks`', problems)
  atMost(slices.length, LIMITS.slices, '`slices`', problems)
  needBuilders(checks, slices.flatMap(s => s.checks), problems)

  const answer = clean(v.say, LIMITS.said)
  const project = new Set<string>()
  if (v.project !== undefined && v.project !== null && !Array.isArray(v.project)) problems.add('`project` has to be a list of commands.')
  listOf(v.project).forEach((x, i) => {
    const command = readCommand(isObject(x) ? x.command : x, `project[${i}]`, problems)
    if (command) project.add(command)
  })
  atMost(project.size, LIMITS.project, 'commands in `project`', problems)
  const setup = readCommand(v.setup, 'setup', problems)
  return result(problems, {
    title: sentence(v.title, LIMITS.title) || run.title || slices[0]?.title || '',
    said: clean(plainly(v.summary), LIMITS.said), ...(answer ? { answer } : {}), setup, project: [...project], checks, slices, questions: readQuestions(v.questions, run),
  })
}

const bare = (text: string): string => text.toLowerCase().replace(/[\s.,;:!?…]+$/u, '').replace(/\s+/gu, ' ')

/**
 * What the planner assumed, as the option that says the same: two rows with the same words would be asked otherwise. One that
 * says more than an option ("Yes, but only for admins") is an answer of its own: the plan stands on all of it.
 */
const assumedOf = (said: string, options: readonly string[]): string => options.find(o => bare(o) === bare(said)) ?? said

/**
 * Questions beyond the limit go: the plan stands on what it assumed anyway. One that the last plan asked too keeps its id, and
 * no other gets that: what the person picked there and has not sent yet would be the answer to this one.
 */
function readQuestions(v: unknown, run: SliceRun): PlanQuestion[] {
  const out: PlanQuestion[] = []
  for (const x of listOf(v)) {
    if (out.length >= LIMITS.questions) break
    const text = isObject(x) ? sentence(x.text, LIMITS.said) : ''
    if (!isObject(x) || !text || out.some(q => q.text === text)) continue
    const options = [...new Set(listOf(x.options).map(o => sentence(o, LIMITS.checkText)).filter(Boolean))].slice(0, LIMITS.options)
    const id = run.plan?.questions.find(q => q.text === text)?.id ?? `q${out.length + 1}${run.plan ? `-${run.seq}` : ''}`
    out.push({ id, text, options, assumed: assumedOf(sentence(x.assumed, LIMITS.said), options) })
  }
  return out
}

/** What the person's words change in a plan that is being built (`mango-change`): only what has not started. */
export interface ChangeReply {
  /** The answer to the person. */
  said: string
  checks: { add: PlannedCheck[]; change: (Pick<Check, 'id'> & Partial<PlannedCheck>)[]; drop: string[] }
  slices: { add: PlannedSlice[]; change: (Pick<Slice, 'id'> & Partial<PlannedSlice>)[]; drop: string[] }
  /** Words for the builders of slices that are in work. */
  tell: { slice: string; words: string }[]
}
export function readChange(text: string, run: SliceRun): Read<ChangeReply> {
  const block = readBlock(text, 'mango-change', ['say', 'slices', 'checks', 'tell'])
  if (!block.ok) return block
  const v = block.value
  const problems = new Problems()
  const parts = (x: unknown) => isObject(x) ? x : {}
  const ofChecks = parts(v.checks)
  const ofSlices = parts(v.slices)
  if (Array.isArray(v.checks) || Array.isArray(v.slices)) problems.add('`checks` and `slices` have to be objects with the lists `add`, `change` and `drop`.')
  const checkNames = new Names(run.checks.map(c => c.id), 'check')
  const sliceNames = new Names(run.slices.map(s => s.id), 'slice')

  /** Whether the plan can still be changed there; if not, why. */
  const free = (id: string): boolean => {
    const s = sliceOf(run, id)
    if (!s) problems.add(`There is no slice ${called(id)}.`)
    else if (s.state === 'merged') problems.add(`Slice ${called(id)} has landed. What it built is changed by a new slice in \`slices.add\`.`)
    else if (s.state === 'dropped') problems.add(`Slice ${called(id)} was left out. Add a new one instead.`)
    else if (s.state !== 'waiting') problems.add(`Slice ${called(id)} has started. Tell its builder what to change in \`tell\`.`)
    return s?.state === 'waiting'
  }
  const freeCheck = (id: string): boolean => {
    const c = checkOf(run, id)
    if (!c) problems.add(`There is no check ${called(id)}.`)
    else if (!canChangeCheck(run, c)) problems.add(`The check ${called(id)} belongs to a slice that has started, or was true before: it stays. Add a new one if something else has to be true.`)
    return !!c && canChangeCheck(run, c)
  }

  const add = readChecks(ofChecks.add, 'checks.add', checkNames, problems, true)
  const change: ChangeReply['checks']['change'] = []
  listOf(ofChecks.change).forEach((x, i) => {
    const id = isObject(x) ? str(x.id).trim() : ''
    if (!isObject(x) || !freeCheck(id)) return
    const command = readCommand(x.command, `checks.change[${i}].command`, problems)
    change.push({
      id, ...(sentence(x.text, LIMITS.checkText) ? { text: sentence(x.text, LIMITS.checkText) } : {}),
      ...(command ? { command } : x.look === true ? { command: null } : {}),
    })
  })
  const drop = [...new Set(listOf(ofChecks.drop).map(x => str(x).trim()))].filter(freeCheck)

  const slices = readSlices(ofSlices.add, 'slices.add', checkNames, sliceNames, problems)
  const changed: ChangeReply['slices']['change'] = []
  listOf(ofSlices.change).forEach((x, i) => {
    const id = isObject(x) ? str(x.id).trim() : ''
    if (!isObject(x) || !free(id)) return
    const title = sentence(x.title, LIMITS.title)
    const brings = sentence(x.brings, LIMITS.brings)
    const brief = readBrief(x.brief, `slices.change[${i}].brief`, problems)
    changed.push({
      id, ...(title ? { title } : {}), ...(brings ? { brings } : {}), ...(brief ? { brief } : {}),
      ...(x.checks !== undefined ? { checks: references(x.checks, id, checkNames, 'check', problems) } : {}),
      ...(x.after !== undefined ? { after: references(x.after, id, sliceNames, 'slice', problems).filter(a => a !== id) } : {}),
    })
  })
  const dropped = [...new Set(listOf(ofSlices.drop).map(x => str(x).trim()))].filter(free)

  const gone = new Set(drop)
  for (const s of [...slices, ...changed]) for (const c of s.checks ?? []) if (gone.has(c)) problems.add(`Slice ${called(s.id)} names the check ${called(c)}, which \`checks.drop\` takes away.`)
  const left = run.slices.filter(s => s.state !== 'dropped' && !dropped.includes(s.id)).flatMap(s => changed.find(c => c.id === s.id)?.checks ?? s.checks)
  needBuilders(add, [...left, ...slices.flatMap(s => s.checks)], problems)
  atMost(run.slices.length + slices.length, LIMITS.slicesEver, 'slices in this run with yours', problems)
  // Dropped ones stay in the record as left out.
  atMost(run.checks.length + add.length, CHECKS_EVER, 'checks in this run with yours', problems)

  const tell: ChangeReply['tell'] = []
  listOf(v.tell).forEach((x, i) => {
    const words = isObject(x) ? clean(x.words, LIMITS.words) : ''
    const s = isObject(x) ? sliceOf(run, str(x.slice).trim()) : undefined
    if (!words) problems.add(`\`tell[${i}]\` needs \`words\`.`)
    else if (!s) problems.add(`\`tell[${i}]\` names a slice that is not there.`)
    else if (isSettled(s)) problems.add(`Slice ${called(s.id)} is over: nobody builds it any more. Add a new slice for it.`)
    else tell.push({ slice: s.id, words })
  })
  const said = clean(v.say, LIMITS.said)
  if (!said) problems.add('`say` is empty: answer the person in a sentence or more.')
  const read = result(problems, { said, checks: { add, change, drop }, slices: { add: slices, change: changed, drop: dropped }, tell })
  return read.ok ? read : { ok: false, why: `${read.why}\n(The block is \`mango-change\`.)` }
}

/** A builder's report (`mango-slice`). The block is optional: without one the text of its first turn is `did`. */
export interface BuildReply {
  did: string
  message?: string
  proposals: CommandProposal[]
  pictures: string[]
  /** A question only the person can answer. */
  ask?: string
  findings: { id: string; test?: string; answer?: string; disputed?: boolean }[]
}
export function readBuild(text: string, run: SliceRun, slice: Slice): BuildReply {
  const block = readBlock(text, 'mango-slice', ['did', 'commit', 'ask'])
  // Once a slice is described, what a later turn says beside its block is about that turn, not about the slice.
  const prose = slice.did ? '' : clean(proseOf(str(text)), LIMITS.said)
  if (!block.ok) return { did: prose, proposals: [], pictures: [], findings: [] }
  const v = block.value
  const message = clean(v.commit, LIMITS.message)
  const ask = clean(v.ask, LIMITS.said)

  const proposals: CommandProposal[] = []
  for (const x of listOf(v.commands)) {
    const command = isObject(x) ? commandOf(x.command) : null
    if (!isObject(x) || !command) continue
    const check = str(x.check).trim()
    // Only what it was asked to make true, never what holds for everybody.
    const own = slice.checks.includes(check) ? checkOf(run, check) : undefined
    const id = own ? own.id : check === 'setup' ? null : undefined
    // One that passes without the slice proves nothing, whoever names it.
    if (id === undefined || command === (own ? own.command : run.setup) || command === own?.hollow) continue
    const before = proposals.findIndex(p => p.check === id)
    if (before >= 0) proposals.splice(before, 1)
    proposals.push({ check: id, command })
  }

  const findings = new Map<string, BuildReply['findings'][number]>()
  for (const x of listOf(v.findings)) {
    const id = isObject(x) ? str(x.id).trim() : ''
    if (!isObject(x) || !openFindings(slice).some(f => f.id === id)) continue
    const test = line(x.test, LIMITS.command)
    const answer = clean(x.why, LIMITS.said)
    // Without a reason there is nothing to decide about.
    findings.set(id, { id, ...(test ? { test } : {}), ...(answer ? { answer } : {}), ...(x.disputed === true && answer ? { disputed: true } : {}) })
  }
  const pictures = [...new Set(listOf(v.pictures).map(x => str(isObject(x) ? x.path : x).trim()))]
    .filter(p => p.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(p) && /\.(png|jpe?g)$/i.test(p)).slice(0, LIMITS.pictures)
  return {
    did: clean(v.did, LIMITS.said) || prose, ...(message ? { message } : {}), proposals, pictures, ...(ask ? { ask } : {}), findings: [...findings.values()],
  }
}

/** A review (`mango-review`). A serious finding without proof comes back as minor. */
export interface ReviewReply {
  said: string
  findings: Omit<Finding, 'id' | 'state'>[]
  /** What became of findings of earlier reviews. */
  earlier: { id: string; state: 'fixed' | 'open' | 'dismissed'; why?: string }[]
}
export function readReview(text: string, _run: SliceRun, slice: Slice): Read<ReviewReply> {
  const block = readBlock(text, 'mango-review', ['findings', 'earlier'])
  if (!block.ok) return block
  const v = block.value
  const problems = new Problems()
  if (!Array.isArray(v.findings)) problems.add('`findings` has to be a list, empty when you found nothing.')
  const findings: ReviewReply['findings'] = []
  listOf(v.findings).forEach((x, i) => {
    const title = isObject(x) ? sentence(x.title, LIMITS.checkText) : ''
    if (!isObject(x) || !title) return problems.add(`\`findings[${i}]\` needs a \`title\`.`)
    if (x.severity !== 'serious' && x.severity !== 'minor') return problems.add(`\`findings[${i}].severity\` has to be "serious" or "minor".`)
    const proof = clean(x.proof, LIMITS.finding)
    const file = line(x.file, 1000)
    const at = typeof x.line === 'number' ? x.line : Number.parseInt(str(x.line), 10)
    findings.push({
      title, detail: clean(x.detail, LIMITS.finding), severity: x.severity === 'serious' && proof ? 'serious' : 'minor',
      ...(file ? { file } : {}), ...(Number.isInteger(at) && at >= 1 && at <= 1e9 ? { line: at } : {}), ...(proof ? { proof } : {}),
    })
  })
  // The heavy ones first, so that a cut never takes one of them.
  findings.sort((a, b) => Number(b.severity === 'serious') - Number(a.severity === 'serious'))

  const known = new Set(slice.reviews.flatMap(r => r.findings).map(f => f.id))
  const earlier = new Map<string, ReviewReply['earlier'][number]>()
  listOf(v.earlier).forEach((x, i) => {
    const id = isObject(x) ? str(x.id).trim() : ''
    if (!isObject(x) || !known.has(id)) return
    if (x.state !== 'fixed' && x.state !== 'open' && x.state !== 'dismissed') return problems.add(`\`earlier[${i}].state\` has to be "fixed", "open" or "dismissed".`)
    const why = clean(x.why, LIMITS.said)
    earlier.set(id, { id, state: x.state, ...(why ? { why } : {}) })
  })
  for (const f of openFindings(slice, 'serious')) if (!earlier.has(f.id)) problems.add(`\`earlier\` says nothing about ${called(f.id)}: is it "fixed", still "open", or "dismissed" because it is no problem?`)
  return result(problems, { said: clean(v.summary, LIMITS.said), findings: findings.slice(0, LIMITS.findings), earlier: [...earlier.values()] })
}

/** The look at the whole result (`mango-last`). */
export interface LastReply {
  said: string
  checks: PlannedCheck[]
  slices: PlannedSlice[]
  /** Rules for later reviews, when it suggests some. */
  rules?: Pick<RuleHint, 'text' | 'why'>[]
}
export function readLast(text: string, run: SliceRun): Read<LastReply> {
  const block = readBlock(text, 'mango-last', ['summary', 'slices'])
  if (!block.ok) return block
  const v = block.value
  const problems = new Problems()
  const checkNames = new Names(run.checks.map(c => c.id), 'check')
  const checks = readChecks(v.checks, 'checks', checkNames, problems, false)
  const slices = readSlices(v.slices, 'slices', checkNames, new Names(run.slices.map(s => s.id), 'slice'), problems)
  const said = clean(v.summary, LIMITS.said)
  if (!said) problems.add('`summary` is empty: say what is there now, in a few sentences for the person.')
  for (const s of slices) if (!s.checks.length) problems.add(`Slice ${called(s.id)} names no check. Say what must be true once it has landed.`)
  needBuilders(checks, slices.flatMap(s => s.checks), problems)
  atMost(slices.length, Math.min(LIMITS.lastSlices, LIMITS.slicesEver - run.slices.length), '`slices`', problems)
  atMost(run.checks.length + checks.length, CHECKS_EVER, 'checks in this run with yours', problems)
  const rules = readRules(v.rules)
  return result(problems, { said, checks, slices, ...(rules.length ? { rules } : {}) })
}

/** What cannot be a rule goes: nobody needs a suggestion so much that it is asked for again. One cut in the middle is none. */
function readRules(v: unknown): NonNullable<LastReply['rules']> {
  return listOf(v).flatMap((x) => {
    const text = isObject(x) ? visible(plainly(x.text), 1e6).replace(/^[-*+#\s]+/, '') : ''
    if (!isObject(x) || !text || text.length > LIMITS.rule) return []
    const why = visible(plainly(x.why), LIMITS.checkText)
    return [{ text, ...(why ? { why } : {}) }]
  }).slice(0, LIMITS.hints)
}
