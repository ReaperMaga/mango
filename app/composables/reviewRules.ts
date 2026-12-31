import { RULES_FILE } from '~/slices/contract'
import { call } from '~/composables/useBackend'
import { t } from '~/i18n'
import { useFiles } from '~/stores/files'
import { useSlices } from '~/stores/slices'
import { useWorkspace } from '~/stores/workspace'
import type { WriteResult } from '~/types/ipc'
import { addRule, readRules, writeRules, type RulesText } from '~/utils/reviewRules'
import { learnt, RULE_GUIDES, rulesAnswered, rulesQuestion } from '~/utils/reviewRulesAsk'
import { askChoice, askFirst, askTarget } from '~/utils/runWorkspace'

/**
 * The project's review rules on this computer or in its environment: read, saved, one added, some suggested. The runs read
 * the file themselves before every review (`DiskOps.rules`), so nothing else has to be told.
 */

export interface ReviewRules extends RulesText {
  /** The file as it was read; null: there is none. */
  file: string | null
  /** What a save expects to find there, and the mark at its very beginning that it keeps. */
  hash: string | null
  modifiedMs: number | null
  bom: boolean
}

/** The file changed since it was read, so nothing was saved. `now`: what it says. */
export class RulesChanged extends Error {
  readonly now: ReviewRules
  constructor(now: ReviewRules) {
    super(t('slices.rules.changed'))
    this.now = now
  }
}

/** Two rules added at once, or an agent that is at the file too: read again and go on. */
const TRIES = 4

const wordsOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).trim()
/** The backend's reason as a sentence for the person. */
const sentence = (e: unknown): Error => new Error(wordsOf(e).replace(/[^.!?…]$/, '$&.') || t('files.op.wentWrong'))
/** In the words of `files.rs`, for a project here and in an environment alike. */
const isMissing = (e: unknown, file: string): boolean => wordsOf(e) === `${file} no longer exists`

async function read(root: string): Promise<ReviewRules> {
  try {
    const c = await call('fs_read_file', { root, file: RULES_FILE })
    if (c.text === null) throw new Error(t('slices.rules.noText'))
    return { ...readRules(c.text), file: c.text, hash: c.hash ?? null, modifiedMs: c.modifiedMs, bom: c.bom }
  } catch (e) {
    if (isMissing(e, RULES_FILE)) return { ...readRules(null), file: null, hash: null, modifiedMs: null, bom: false }
    throw sentence(e)
  }
}

/** One write of the whole file. Null: it is not as it was read any more. */
async function write(root: string, was: ReviewRules, text: string): Promise<WriteResult | null> {
  try {
    if (was.file === null) return await call('fs_create_file', { root, file: RULES_FILE, text })
    const saved = await call('fs_write_file', {
      root, file: RULES_FILE, text, bom: was.bom, expectedModifiedMs: was.modifiedMs, expectedHash: was.hash,
    })
    return saved.saved ? saved : null
  } catch (e) {
    if (was.file === null ? wordsOf(e) === `${RULES_FILE} already exists` : isMissing(e, RULES_FILE)) return null
    throw sentence(e)
  }
}

/** `file`: all of it. */
async function save(root: string, was: ReviewRules, file: string): Promise<ReviewRules> {
  if (file === (was.file ?? '')) return was
  // An editor that has the file open saves before, and shows it as it is afterwards.
  const done = await useFiles().aroundChange([root], async () => {
    for (let at = was; ;) {
      const saved = await write(root, at, file)
      if (saved) return { ...readRules(file), file, hash: saved.hash ?? null, modifiedMs: saved.modifiedMs, bom: was.bom }
      const now = await read(root)
      // A write whose answer was lost is there all the same.
      if (now.file === file) return now
      // Only touched: it is what the person saw.
      if (at !== was || now.file !== was.file) throw new RulesChanged(now)
      at = now
    }
  })
  if (was.file === null) void useFiles().refreshTree(root)
  window.dispatchEvent(new CustomEvent('mango:files-changed', { detail: { path: root } }))
  return done
}

/** The rules as they are now. Rejects with a sentence for the person. */
export async function loadReviewRules(path: string): Promise<ReviewRules> {
  return useFiles().aroundRead([path], () => read(path))
}

/** Saves what stands in the box. Rejects with a sentence, and never overwrites a file that changed since it was read (`RulesChanged`). */
export async function saveReviewRules(path: string, was: ReviewRules, text: string): Promise<ReviewRules> {
  return save(path, was, writeRules(was.file, text))
}

/** One more rule at the end, for "Yes, always". Resolves once it is in the file. */
export async function addReviewRule(path: string, rule: string): Promise<void> {
  for (let i = 1; ; i++) {
    const was = await loadReviewRules(path)
    try {
      await save(path, was, addRule(was.file, rule))
      return
    } catch (e) {
      if (!(e instanceof RulesChanged) || i === TRIES) throw e
    }
  }
}

/** The model of Ask Mango: the one chosen there, else the first agent that is here. */
function asked() {
  const ws = useWorkspace()
  const first = askFirst(ws.agents)
  return askTarget(ws.askModel || (first === 'claude' ? 'sonnet' : askChoice(first, 'default')))
}

/**
 * Rules this project does not have yet, from one question to a model that only reads what it is given. May be none.
 * `signal`: nobody waits for them any more, so the model stops.
 */
export async function suggestReviewRules(path: string, text: string, signal?: AbortSignal): Promise<string[]> {
  let failed: unknown
  const guides = (await Promise.all(Object.keys(RULE_GUIDES).map(async (name) => {
    try {
      return { name, text: (await call('fs_read_file', { root: path, file: name })).text ?? '' }
    } catch (e) {
      if (!isMissing(e, name)) failed = e
      return { name, text: '' }
    }
  }))).filter(g => g.text.trim())
  // Without a word about the project a model could only guess.
  if (!guides.length && failed) throw sentence(failed)
  const { problems, refused } = learnt(useSlices().runs.filter(r => r.projectPath === path))
  const prompt = rulesQuestion({ guides, rules: text, problems, refused })
  if (!prompt || signal?.aborted) return []
  const id = crypto.randomUUID()
  const cancel = () => void call('plugin_question_cancel', { id }).catch(() => {})
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    return rulesAnswered(await call('plugin_question', { ...asked(), id, prompt }), { rules: text, refused })
  } catch (e) {
    throw sentence(e)
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}
