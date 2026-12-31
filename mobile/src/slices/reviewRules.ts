import { addRule, keepTyped, readRules, writeRules } from '~/utils/reviewRules'
import { backend } from '@/remote'
import { RULES_CHANGED } from '@/remote/workspace'
import type { RulesDraft } from './page'

/**
 * The project's review rules (`REVIEW.md`) in its environment, as the box of the phone has them (`~/utils/reviewRules`). Every
 * review reads the file itself, so nothing else has to be told.
 */

const draftOf = ({ content, version }: { content: string | null; version: string | null }): RulesDraft => ({ file: content, version, text: readRules(content).text })
/** What the file says now, and below it the lines the person had typed. */
const onto = (now: RulesDraft, draft: RulesDraft): RulesDraft => ({ ...now, text: keepTyped(readRules(now.file), readRules(draft.file), draft.text) })

export const isChanged = (rules: RulesDraft) => writeRules(rules.file, rules.text) !== (rules.file ?? '')

/**
 * The rules as they are now, with what the person began to change. `draft`: that, asked for once the file is here, because
 * they may write while it is read. `moved`: the file is another than the one they began with.
 */
export async function loadRules(path: string, draft: () => RulesDraft | null): Promise<{ rules: RulesDraft; moved: boolean }> {
  const now = draftOf(await backend.reviewRules(path))
  const mine = draft()
  if (!mine || !isChanged(mine)) return { rules: now, moved: false }
  return mine.version === now.version ? { rules: mine, moved: false } : { rules: onto(now, mine), moved: true }
}

/** `saved` false: the file has changed since it was read, and `rules` is what it says now, with what was typed. */
export async function saveRules(path: string, draft: RulesDraft): Promise<{ rules: RulesDraft; saved: boolean }> {
  const file = await backend.reviewRules(path, { version: draft.version, content: writeRules(draft.file, draft.text) })
  return file.changed ? { rules: onto(draftOf(file), draft), saved: false } : { rules: draftOf(file), saved: true }
}

/** One more rule at the end, for "Yes, always". Nothing to do when it stands there already: only the run has not heard of it then. */
export async function putRule(path: string, rule: string): Promise<void> {
  let file = await backend.reviewRules(path)
  for (let tries = 0; tries < 3; tries++) {
    const content = addRule(file.content, rule)
    if (content === (file.content ?? '')) return
    file = await backend.reviewRules(path, { version: file.version, content })
    if (!file.changed) return
  }
  throw new Error(RULES_CHANGED)
}
