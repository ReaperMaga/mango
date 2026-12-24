import { useLocale, useT, type Key } from '@/i18n'
import type { Area } from '@/i18n/messages/area'
import { phone } from '@/i18n/messages'

/**
 * The old way to translate, for screens not moved to `useT` yet: by the English text itself. A thin layer over
 * `src/i18n`; new code never uses it, and it goes away with the last of those screens.
 */

/** Texts that are the desktop's own messages, by its keys. */
const SHARED: Record<string, Key> = {
  'You allowed this': 'chat.approval.allowed',
  'You denied this': 'chat.approval.denied',
  'Not answered': 'chat.notAnswered',
  'You': 'chat.message.you',
  'Agent': 'chat.message.agent',
  'Reply': 'chat.message.reply',
  'Send': 'chat.composer.send',
  'Stop': 'chat.stop',
  'Allow once': 'chat.approval.allow',
  'Deny': 'rules.action.deny',
  'Allow': 'rules.action.allow',
  'Command prefix': 'rules.prefix',
  'Add rule': 'rules.add',
  'All projects': 'rules.scope.global',
  'Decision': 'graphUI.kind.decision',
  'Not installed': 'agents.cli.notInstalled',
  'Installed': 'agents.cli.installed',
  'Not signed in': 'agents.cli.notSignedIn',
  'Signed in': 'agents.cli.signedIn',
  'Update': 'agents.row.update',
  'Try again': 'common.actions.retry',
  'Open': 'common.actions.open',
  'Cancel': 'common.actions.cancel',
  'Back': 'common.actions.back',
  'Save': 'common.actions.save',
  'Close': 'common.actions.close',
  'Edit': 'common.actions.edit',
  'Refresh': 'common.actions.refresh',
  'Install': 'common.actions.install',
  'Sign in': 'common.actions.signIn',
  'Today': 'common.time.today',
  'Environment': 'envs.tool.title',
  'Connected': 'envs.state.connected',
  'Environments': 'settings.nav.environments',
  'Settings': 'settings.title',
  'General': 'settings.nav.general',
  'Appearance': 'settings.nav.appearance',
  'Projects': 'settings.nav.projects',
  'Chats': 'settings.nav.behavior',
  'Agents': 'settings.nav.agents',
  'Notifications': 'settings.nav.notifications',
  'Voice': 'settings.nav.voice',
  'Plugins': 'settings.nav.plugins',
  'Archive': 'settings.nav.archive',
  'Restore': 'settings.archive.restore',
  'Permissions': 'settings.projects.permissions',
  'Pin': 'settings.projects.pin',
  'Language': 'general.language.title',
  'Confirmations': 'general.confirm.title',
  'Project': 'run.project',
  'Remove': 'run.dialog.drop',
  'New chat': 'shell.chat.new',
  'Settle': 'shell.chat.markSettled',
  'Status': 'shell.chat.statusGroup',
  'Working': 'shell.status.running',
  'Needs you': 'shell.status.waiting',
  'Failed': 'shell.status.error',
  'Idle': 'shell.status.idle',
  'Settled': 'shell.status.done',
  'Finished': 'shell.notify.done',
  'Running': 'graphUI.status.running',
  'Simulated': 'shell.usage.simulated',
  'Search': 'shell.menu.search',
  'Find in chat': 'shell.shortcuts.labels.find-chat',
  'Runs': 'shell.sidebar.runs',
  'Files': 'shell.tools.files',
  'Terminal': 'shell.tools.terminal',
  'Actions': 'shell.tools.actions',
  'Releases': 'shell.tools.releases',
  'Browser': 'terminal.browser.label',
  'Project files': 'files.tree.label',
  'Preview': 'runUI.preview',
  'Attach files': 'shell.backend.attach',
  'Changes': 'git.changes',
  'No changes': 'git.panel.noChanges',
  'Branches': 'git.branches.title',
  'Current branch': 'git.branches.current',
  'New branch': 'git.log.newBranch',
  'Commit': 'git.log.commit',
  'Clear filters': 'git.log.clearFilters',
  'All branches': 'actions.scope.all',
  'All runs': 'actions.all',
  'success': 'actions.state.success',
  'failure': 'actions.state.failure',
  'cancelled': 'actions.state.cancelled',
  'skipped': 'actions.state.skipped',
  'Worktrees': 'worktrees.title',
  'Remove worktree': 'worktrees.end.action',
  'Pull request': 'links.noun.pullRequest',
  'Issue': 'links.noun.issue',
  'Merged': 'links.state.merged',
  'Orchestrator': 'orchestrator.name',
  'Team': 'orchestrator.setup.team',
  'Model': 'orchestrator.picker.model',
  'Tasks': 'orchestrator.overview.tasks',
  'Pause': 'orchestrator.overview.pause',
  'Resume': 'orchestrator.overview.resume',
  'major': 'orchestrator.overview.severity.major',
  'minor': 'orchestrator.overview.severity.minor',
  'blocker': 'orchestrator.overview.severity.blocker',
  'draft': 'orchestrator.state.draft',
  'running': 'graphUI.status.running',
  'paused': 'orchestrator.state.paused',
  'failed': 'orchestrator.state.failed',
  'pending': 'orchestrator.overview.phaseState.pending',
  'working': 'orchestrator.overview.phaseState.working',
  'building': 'orchestrator.overview.phaseState.working',
  'reviewing': 'orchestrator.overview.phaseState.reviewing',
  'fixing': 'orchestrator.overview.phaseState.fixing',
  'done': 'orchestrator.overview.phaseState.done',
  'Stopped': 'graphUI.status.stopped',
  'Interrupted': 'graphUI.status.interrupted',
  'Incomplete': 'graphUI.status.incomplete',
  'Unverified': 'graphUI.status.unverified',
  'passed': 'runUI.passed',
  'unverified': 'runUI.unverified',
  'blocked': 'runUI.blocked',
  'awaiting-integration': 'runUI.awaiting-integration',
  'ready': 'runUI.ready',
  'Outdated': 'runUI.outdated',
  'reviewer': 'runUI.reviewer',
  'Reviewer': 'runUI.reviewer',
  'manual': 'runUI.manual',
  'tool': 'runUI.tool',
  'Messages': 'chat.context.parts.messages',
  'Recipient': 'runUI.recipient',
  'Open chat': 'runUI.chat',
  'Priority': 'runUI.priority',
  'High': 'runUI.high',
  'Normal': 'runUI.normal',
  'Low': 'runUI.low',
  'Steer now': 'teamUI.when.now',
  'Create plan': 'setupUI.create',
  'Approve and start': 'runUI.approve',
  'Sign off': 'runUI.sign',
  'Request changes': 'runUI.changesRequest',
  'Accept with reason': 'runUI.accept',
  'The last check uses one lead turn. A pass may need one more turn for the summary, followed by any authorized publication.': 'runUI.recheckHint',
  'All five review rounds are used. Required review cannot be waived. Start a new run to complete it.': 'runUI.mandatoryCap',
  'All five review rounds are used. Further changes require a new run. Only accept an exception if you can document why.': 'runUI.reviewCap',
  'Your instruction is queued. Resolve the pending decision first.': 'runUI.queuedHeld',
  'Agent turn stopped.': 'runUI.stoppedTurn',
  'Unreadable agent reply. Open the chat for details.': 'runUI.unreadableTurn',
  'Agent turn failed.': 'runUI.turnFailed',
  'The last check added work. Delivery and any remaining phases are on hold until you revise the goal or request a new phase.': 'runUI.why_checkLimit',
  'The check requested more phases but could not add them.': 'runUI.why_phaseLimit',
}

/** Words the old screens put a number or a name beside. `src/i18n` has whole sentences for these (`m.mission.members`). */
const FRAGMENTS = {
  agent: ['agent', 'Agent', 'Агент'],
  planned: ['planned', 'Geplant', 'Запланировано'],
  waiting: ['waiting', 'wartet', 'ожидает'],
  error: ['error', 'Fehler', 'ошибка'],
  errors: ['errors', 'Fehler', 'ошибок'],
  finished: ['finished', 'fertig', 'готово'],
  member: ['member', 'Mitglied', 'участник'],
  members: ['members', 'Mitglieder', 'участников'],
  phases: ['Phases complete', 'Phasen abgeschlossen', 'этапов завершено'],
  after: ['After', 'Nach', 'После'],
  replyTo: ['Reply to', 'Antwort an', 'Ответ для'],
} satisfies Area

const fragments = new Map(Object.values(FRAGMENTS).map(row => [row[0] as string, row]))

/** The phone's own messages by their English text; the first of two alike wins. */
const own = new Map<string, Key>()
for (const [area, rows] of Object.entries(phone) as Array<[string, Area]>) {
  for (const [name, [english]] of Object.entries(rows)) if (!own.has(english)) own.set(english, `m.${area}.${name}` as Key)
}

/** The message an English text of an old screen stands for. */
export const keyOfText = (text: string): Key | undefined =>
  (Object.hasOwn(SHARED, text) ? SHARED[text] : undefined) ?? own.get(text)

/** @deprecated Use `useT` from `@/i18n`. */
export function useStrings() {
  const tr = useT()
  const locale = useLocale()
  return (text: string): string => {
    if (locale === 'en') return text
    const fragment = fragments.get(text)
    if (fragment) return fragment[locale === 'de' ? 1 : 2]
    const key = keyOfText(text)
    return key ? tr(key) : text
  }
}
