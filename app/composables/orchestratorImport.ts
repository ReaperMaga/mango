import type { Attachment, Message, Thread } from '~/types/chat'
import type { GhItem, GhJob, GhRun, GhRunJob } from '~/types/ipc'
import type { RunSource } from '~/types/orchestrationSource'
import { cleanExcerpt, failureExcerpts, normalizeSource } from '~/utils/orchestrationSource'
import { t } from '~/i18n'
import { safeHtml } from '~/utils/safeHtml'

interface Proposal {
  path?: string | null
  source: RunSource
  goal: string
  files?: Attachment[]
  replies?: string[]
  excerpts?: string[]
}

export const proposedRun = shallowRef<Proposal | null>(null)
export const sourceReaders = shallowReactive(new Map<string, (id: string) => boolean | Promise<boolean>>())

export function proposeRun(input: Proposal) {
  const source = normalizeSource(input.source)
  if (!source || proposedRun.value || typeof input.goal !== 'string') return
  proposedRun.value = { ...input, source, goal: cleanExcerpt(input.goal) || source.title }
}

const visibleText = (message: Message) => message.parts.flatMap(p => p.type === 'text' ? [p.text] : []).join('\n\n')
export function lastRequest(chat: Thread) {
  return chat.messages.findLast(m => m.role === 'user' && !m.fromAgent && visibleText(m).trim())
}

export function importChat(chat: Thread, message = lastRequest(chat), event?: MouseEvent) {
  if (!message) return
  const selection = window.getSelection()
  const row = (event?.currentTarget as HTMLElement | null)?.closest('[data-message-id]')
  const selected = row && selection && row.contains(selection.anchorNode) && row.contains(selection.focusNode)
    ? selection.toString().trim() : ''
  const text = visibleText(message)
  const rendered = selection?.anchorNode?.parentElement?.closest('[data-message-text]')
  const excerpt = selected && (text.includes(selected) || rendered?.contains(selection?.focusNode ?? null)) ? selected : text
  const replies: string[] = []
  const index = chat.messages.findIndex(m => m.id === message.id)
  for (const m of chat.messages.slice(index + 1, index + 9)) {
    if (m.role === 'user') break
    const reply = cleanExcerpt(visibleText(m), 3000)
    if (reply) replies.push(reply)
  }
  proposeRun({
    source: { kind: 'chat', id: chat.id, title: chat.title, branch: chat.branch ?? undefined },
    path: chat.projectPath, goal: excerpt,
    files: message.attachments?.map(a => ({ ...a })), replies,
  })
}

export function importIssue(path: string, issue: GhItem) {
  const body = document.createElement('template')
  body.innerHTML = safeHtml(issue.bodyHtml, issue.url)
  for (const block of body.content.querySelectorAll('p,br,li,pre,h1,h2,h3,tr')) block.after('\n')
  proposeRun({
    path, source: { kind: 'issue', id: String(issue.number), repo: issue.owner + '/' + issue.repo, title: issue.title, url: issue.url },
    goal: body.content.textContent || issue.title,
  })
}

export function importCI(path: string | null | undefined, run?: GhRun | null, job?: GhJob | GhRunJob | null, head?: GhItem | null) {
  if (!run && !job) return
  const workflow = run?.workflow ?? (job && 'workflow' in job ? job.workflow : '')
  const name = [workflow, job?.name].filter(Boolean).join(' · ')
  const source: RunSource = {
    kind: 'ci', id: String(run?.id ?? job?.id), title: name, url: run?.url ?? job?.url,
    branch: run?.headBranch ?? head?.headRef ?? undefined, revision: run?.headSha ?? head?.headSha ?? undefined,
  }
  const excerpts = job && 'steps' in job ? failureExcerpts(job.steps) : []
  const goal = [t('setupUI.fix', { name }), source.branch, source.revision, normalizeSource(source)?.url].filter(Boolean).join('\n')
  proposeRun({ path, goal, source, excerpts })
}
