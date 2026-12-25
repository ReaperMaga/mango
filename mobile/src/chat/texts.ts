import { chatTextRules } from '~/utils/chatTextRules'
import { lookup, t, type Key } from '@/i18n'
import { inside, sayText } from '@/i18n/ofText'

/**
 * The texts Mango keeps in a chat in English, shown in the phone's language by the desktop's own rules. A chat's
 * file never changes: call these where a text is shown, and any text they do not know comes back as written.
 */
const rules = chatTextRules(lookup)

export const { toolLabel, toolSummary, askTitle, approvalReason, contextPart } = rules

/** The names Mango gives a chat or a task that has none. The file keeps the English one, so every computer shows its own. */
const NAMES = new Map<string, Key>([
  ['Create a pull request', 'm.chat.titlePr'],
  ['Create a merge request', 'm.chat.titleMr'],
  ['Create a release', 'm.chat.titleRelease'],
  ['Sub-agent', 'm.chat.titleSub'],
  ['Team member', 'm.chat.titleMember'],
])
const TASKS = new Map<string, Key>([...NAMES, ['Background command', 'm.chat.titleCommand'], ['Background task', 'm.chat.titleTask']])

/** A chat's title: one Mango gave it in the person's language, with what it adds to a copy ("(branch)"); anyone else's as it is. */
export function chatTitle(title: string): string {
  const [, from, mark] = /^(.+) \((branch|continued)\)$/s.exec(title) ?? []
  if (from) return t(mark === 'branch' ? 'm.chat.titleBranch' : 'm.chat.titleContinued', { title: chatTitle(from) })
  // A run's workers nobody named.
  const worker = /^Worker (\d+)$/.exec(title)
  if (worker) return t('teamUI.set.worker', { n: worker[1]! })
  const own = NAMES.get(title)
  return own ? t(own) : rules.chatTitle(title)
}

/** The name of a task in the background: the agent's words, or Mango's for one without any. */
export const taskTitle = (title: string): string => { const own = TASKS.get(title); return own ? t(own) : title }

/** What the agent wakes up for by itself, a line for each task: the adapters' `resume`. */
const WOKE = /^(Sub-agent|Background command|Background task) (finished|failed|was stopped): (.+)$/
const WHO = { 'Sub-agent': 'sub', 'Background command': 'command', 'Background task': 'task' } as const
const HOW = { finished: 'Finished', failed: 'Failed', 'was stopped': 'Stopped' } as const
function wokeLine(line: string): string {
  const [, who, how, title] = WOKE.exec(line) ?? []
  if (!title) return line
  return t(`m.chat.${WHO[who as keyof typeof WHO]}${HOW[how as keyof typeof HOW]}`, { title: taskTitle(title) })
}

/** Why the phone's `/ask` did not go out or came back without an answer, as releases up to 0.7 wrote it. */
const OWN = new Map<string, Key>([
  ['Only a top-level chat can ask another agent.', 'm.chat.askNested'],
  ['Use /ask codex <question> with a plain text question and no attachments.', 'm.chat.askUsage'],
  ['The call failed.', 'm.chat.askFailed'],
])

/** Notices around an error: its own words are Mango's or a server's, and the desktop's rule for the rest puts them in as they are. */
const AROUND = [
  /^(Not sent: .+?\. )(.*)()$/s,
  /^(Nothing to send: the attached files could not be put into the remote environment\. )(.*)()$/s,
  /^(Could not make a (?:worktree|workspace) for this chat: )(.*)(\. Nothing ran yet; send a message to try again \(what you wrote goes along\)\.)$/s,
]

/** A run-level notice: the desktop's, those of a handoff and of `/ask`, which the desktop leaves in English, and what a run failed with. */
export function noticeText(text: string): string {
  if (text === 'Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.') return t('m.chat.handoffNothing')
  const continues = /^Continues “(.*)”\. (.+) gets this handoff with your first message, not the conversation before it\.$/s.exec(text)
  if (continues) return t('m.chat.handoffFrom', { title: chatTitle(continues[1]!), agent: continues[2]! })
  const continued = /^Continued in a new chat: “(.*)”\.$/s.exec(text)
  if (continued) return t('m.chat.handoffTo', { title: chatTitle(continued[1]!) })
  const asked = /^Asked (Claude Code|Codex|OpenCode)$/.exec(text)
  if (asked) return t('m.chat.askedAgent', { agent: asked[1]! })
  if (text === 'A background task finished.') return t('m.chat.woke')
  // A command's title may run over several lines: only the ones that begin a task are Mango's.
  if (WOKE.test(text.split('\n')[0]!)) return text.split('\n').map(wokeLine).join('\n')
  const own = OWN.get(text)
  if (own) return t(own)
  for (const around of AROUND) {
    const [, before, error, after] = around.exec(text) ?? []
    if (error) return rules.noticeText(before! + inside(error, t) + after!)
  }
  const said = rules.noticeText(text)
  // How a run ended ("Mango: …" too): the file has it in English.
  return said === text ? sayText(text, t) : said
}
