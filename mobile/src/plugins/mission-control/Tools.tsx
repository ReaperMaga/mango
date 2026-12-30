import { useState } from 'react'
import { View } from 'react-native'
import { Clock, FileText, GitPullRequest, MailOpen, MessageSquare, Network, RotateCcw, Square, SquareCheck, X } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { workdirOf } from '~/utils/worktrees'
import { useAgentModels } from '@/agents/models'
import { footprintLabel, replyFootprint } from '@/chat/changes'
import { plainText } from '@/chat/find'
import { chatTitle } from '@/chat/texts'
import { useT, type Key } from '@/i18n'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { isBusy, readOnlyChat } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, Field, IconButton, ListRow, ListSection, Segmented, Sheet, Text, TextField, ToggleRow, haptic, icon } from '@/ui'
import { usageText } from './board'
import { keptTags, shownTags, tagKey, tagText, topics, usageReport, type Group, type Mark } from './organizer'
import { finishReview } from './review'
import { useBoard, type BoardView } from './settings'

const GROUPS: Record<Group, Key> = {
  Status: 'shell.chat.statusGroup', Project: 'run.project', Agent: 'chat.message.agent', Model: 'orchestrator.picker.model', Team: 'orchestrator.setup.team',
}
const PRIORITIES: Record<NonNullable<Mark['priority']>, Key> = { Low: 'runUI.low', Normal: 'runUI.normal', High: 'runUI.high' }

/** How the board is laid out and what it leaves out, its saved views, and what its chats reported as used. */
export function BoardTools({ chats, current, nameOf, onChange, apply, onClose }: {
  chats: Thread[]
  current: Omit<BoardView, 'name'>
  /** What a group is called: a project's name for its path, a run's title for its id. */
  nameOf: (key: string, group: Group) => string
  onChange: (change: Partial<Pick<BoardView, 'focus' | 'tag'>>) => void
  apply: (view: BoardView) => void
  onClose: () => void
}) {
  const tr = useT()
  const s = useStyles()
  const [period, setPeriod] = useState('7')
  const [name, setName] = useState('')
  const { group, marks, views } = useBoard()
  const chosen = current.tag ? tagKey(current.tag) : ''
  const tags = [...new Set([...chats.flatMap(c => topics(c, marks[c.id])), ...(chosen ? [chosen] : [])])].sort()
  const report = usageReport(chats, Number(period), group, Date.now(), chat => usageText(chat, tr))
  const taken = views.some(v => v.name === name.trim())
  const save = () => {
    if (!name.trim() || taken) return
    haptic('success')
    useBoard.setState({ views: [...views, { ...current, name: name.trim() }] })
    setName('')
  }
  const remove = (view: BoardView) => useBoard.setState({ views: views.filter(item => item.name !== view.name) })
  return (
    <Sheet visible size="large" title={tr('m.mission.board')} onClose={onClose}>
      <ListSection>
        <ToggleRow title={tr('m.mission.focus')} subtitle={tr('m.mission.focusHint')} value={current.focus} onChange={focus => onChange({ focus })} />
      </ListSection>
      <ListSection title={tr('m.mission.groupBy')} line>
        <Choices label={tr('m.mission.groupBy')} options={(Object.keys(GROUPS) as Group[]).map(value => ({ value, label: tr(GROUPS[value]) }))} value={group} onChange={value => useBoard.setState({ group: value })} />
      </ListSection>
      {tags.length
        ? (
            <ListSection title={tr('m.mission.tag')} line>
              <Choices label={tr('m.mission.tag')} options={['', ...tags].map(value => ({ value, label: tagText(value, tr) || tr('m.mission.allTags') }))} value={chosen} onChange={tag => onChange({ tag })} />
            </ListSection>
          )
        : null}
      <ListSection title={tr('m.mission.views')} footer={tr('m.mission.viewsHint')} line>
        {views.map(view => (
          <ListRow
            key={view.name}
            title={view.name}
            accessory="none"
            trailing={<IconButton icon={X} label={tr('chat.composer.remove', { name: view.name })} edge="end" onPress={() => remove(view)} />}
            onPress={() => { apply(view); onClose() }}
            onLongPress={() => remove(view)}
          />
        ))}
        <TextField label={tr('m.mission.viewName')} value={name} onChangeText={setName} maxLength={60} returnKeyType="done" onSubmitEditing={save} />
        <Button label={tr('m.mission.saveView')} style={s.under} disabled={!name.trim() || taken} onPress={save} />
      </ListSection>
      <ListSection title={tr('m.mission.usage')} footer={tr('m.mission.usageHint')} line>
        <Segmented
          label={tr('m.mission.period')}
          value={period}
          onChange={setPeriod}
          options={[{ value: '1', label: tr('common.time.today') }, { value: '7', label: tr('m.mission.days7') }, { value: '30', label: tr('m.mission.days30') }]}
        />
        {report.map(([key, value]) => <ListRow key={key} title={nameOf(key, group)} subtitle={value} />)}
        {report.length ? null : <ListRow title={tr('m.mission.noUsage')} titleTone="subtle" />}
      </ListSection>
    </Sheet>
  )
}

/** One choice of several as the section's own rows (`OptionRows` brings a section with it, for a sheet of its own). */
function Choices<V extends string>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (value: V) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(o => (
        <ListRow
          key={o.value}
          title={o.label}
          role="radio"
          checked={o.value === value}
          accessory={o.value === value ? 'check' : 'none'}
          onPress={() => { haptic('select'); onChange(o.value) }}
        />
      ))}
    </View>
  )
}

type Asked = 'stop' | 'retry' | 'tasks'
const QUESTIONS: Record<Asked, { title: Key; message: Key; action: Key }> = {
  stop: { title: 'm.mission.stopAsk', message: 'm.mission.stopHint', action: 'm.run.confirmStop' },
  retry: { title: 'm.mission.retryAsk', message: 'm.mission.retryHint', action: 'm.mission.confirmRetry' },
  tasks: { title: 'm.mission.startAsk', message: 'm.mission.startHint', action: 'm.mission.confirmStart' },
}

/** Everything there is to do with a chat from the board, and what is only noted about it on this phone. */
export function ChatTools({ chat, remote, where, pull, onPull, onTeam, onReview, onOpen, onClose }: {
  chat: Thread
  /** Another computer has a run going in it: the phone only watches. */
  remote: boolean
  where: string
  pull?: { title: string; checks?: string }
  onPull?: () => void
  onTeam?: () => void
  onReview?: () => void
  onOpen: () => void
  onClose: () => void
}) {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const { marks, mark, templates } = useBoard()
  const m = marks[chat.id] ?? {}
  const [asked, setAsked] = useState<Asked | null>(null)
  const [tasks, setTasks] = useState('')
  const tags = m.tags ?? topics(chat).join(', ')
  /** The tags field while it is typed in: a word half written may be a tag of Mango's in another language. */
  const [typed, setTyped] = useState<string | null>(null)
  const { label: model } = useAgentModels(chat.agent, workdirOf(chat), chat.model)
  const store = useThreads.getState()
  const writable = !remote && !readOnlyChat(chat)
  const last = chat.messages.findLast(msg => msg.role === 'user' && !msg.fromAgent)
  const text = last && !last.attachments?.length ? plainText(last).trim() : ''
  const idle = writable && !isBusy(chat)
  const list = tasks.split(/^---\s*$/m).map(part => part.trim()).filter(Boolean)
  const reminded = (m.until ?? 0) > Date.now()
  const footprint = replyFootprint(chat)
  const facts = [
    where,
    [AGENTS[chat.agent].name, chat.model !== 'default' ? model : ''].filter(Boolean).join(' · '),
    [footprint ? footprintLabel(footprint) : '', usageText(chat, tr)].filter(Boolean).join(' · '),
  ].filter(Boolean)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const title = chatTitle(chat.title)

  const act = () => {
    // It may have moved on while the question stood there.
    if (store.byId(chat.id) === chat && !useThreads.getState().elsewhere[chat.id]) {
      if (asked === 'stop') void store.stop(chat.id)
      else if (asked === 'retry') void store.send(chat.id, text)
      else void runSequence(chat, list)
    }
    onClose()
  }
  const ask = (what: Asked) => { haptic('warning'); setAsked(what) }

  // The question takes the place of the rows, which come back as they were.
  if (asked) {
    const q = QUESTIONS[asked]
    return (
      <Sheet visible size="large" title={title} onClose={onClose}>
        <ConfirmBox
          title={tr(q.title, {}, list.length)}
          message={asked === 'retry' ? `${tr(q.message)}\n\n${text.length > 300 ? `${text.slice(0, 300).trimEnd()}…` : text}` : tr(q.message)}
          keepLabel={tr('common.actions.cancel')}
          actionLabel={tr(q.action)}
          danger={asked === 'stop'}
          onKeep={() => setAsked(null)}
          onConfirm={act}
        />
      </Sheet>
    )
  }

  const dropTemplate = (prompt: string) => useBoard.setState({ templates: templates.filter(x => x !== prompt) })
  return (
    <Sheet visible size="large" title={title} onClose={onClose}>
      <View style={s.facts}>
        {facts.map((fact, i) => <Text key={i} variant="caption" tone="subtle">{fact}</Text>)}
        {chat.branch ? <Text variant="mono" tone="subtle" selectable>{chat.branch}</Text> : null}
      </View>

      <ListSection line>
        <ListRow title={tr('runUI.chat')} leading={<MessageSquare {...gray} />} onPress={onOpen} />
        {onReview ? <ListRow title={tr('m.mission.review')} leading={<SquareCheck {...gray} />} onPress={onReview} /> : null}
        {onTeam ? <ListRow title={tr('m.run.progress')} leading={<Network {...gray} />} onPress={onTeam} /> : null}
        {onReview && writable ? (
          <ListRow title={tr('m.mission.markRead')} leading={<MailOpen {...gray} />} accessory="none" onPress={() => {
            if (finishReview(store, chat, 'read')) onClose()
          }} />
        ) : null}
        {pull ? <ListRow title={pull.title} subtitle={pull.checks ?? tr('m.mission.openChecks')} leading={<GitPullRequest {...gray} />} onPress={onPull} /> : null}
        {writable && isBusy(chat) ? <ListRow title={tr('chat.stop')} destructive leading={<Square {...gray} />} accessory="none" onPress={() => ask('stop')} /> : null}
        {idle && chat.status === 'error' && text ? <ListRow title={tr('m.mission.retry')} leading={<RotateCcw {...gray} />} accessory="none" onPress={() => ask('retry')} /> : null}
      </ListSection>

      {chat.messages.length
        ? (
            <ListSection title={tr('m.mission.recent')} line>
              {chat.messages.slice(-6).map(msg => (
                <ListRow
                  key={msg.id}
                  title={tr(msg.role === 'user' ? 'chat.message.you' : 'chat.message.agent')}
                  titleTone="muted"
                  subtitle={plainText(msg).slice(0, 12000).trim() || tr('m.mission.noText')}
                  subtitleLines={5}
                />
              ))}
            </ListSection>
          )
        : null}

      <ListSection title={tr('m.mission.onDevice')} line>
        <ToggleRow title={tr('m.mission.pinned')} value={!!m.pin} onChange={pin => mark(chat.id, { pin })} />
        <ToggleRow title={tr('m.mission.pinOnFailure')} value={!!m.autoPin} onChange={autoPin => mark(chat.id, { autoPin })} />
        <ListRow
          title={tr(reminded ? 'm.mission.cancelReminder' : 'm.mission.remind')}
          leading={<Clock {...gray} />}
          accessory="none"
          onPress={() => { haptic('select'); mark(chat.id, { until: reminded ? undefined : Date.now() + 3600000 }) }}
        />
        <View style={s.fields}>
          <Field label={tr('runUI.priority')}>
            <Segmented
              label={tr('runUI.priority')}
              value={m.priority ?? 'Normal'}
              onChange={priority => mark(chat.id, { priority })}
              options={(['Low', 'Normal', 'High'] as const).map(value => ({ value, label: tr(PRIORITIES[value]) }))}
            />
          </Field>
          <TextField label={tr('m.mission.tags')} value={typed ?? shownTags(tags, tr)} onChangeText={(value) => { setTyped(value); mark(chat.id, { tags: keptTags(value) }) }} onBlur={() => setTyped(null)} />
        </View>
        <ToggleRow title={tr('m.mission.autoTags')} value={m.tags === undefined} onChange={(auto) => { setTyped(null); mark(chat.id, { tags: auto ? undefined : tags }) }} />
        <View style={s.fields}>
          <TextField label={tr('m.mission.note')} multiline value={m.note ?? ''} onChangeText={note => mark(chat.id, { note })} />
        </View>
      </ListSection>

      {idle
        ? (
            <>
              <ListSection title={tr('m.mission.templates')} footer={tr('m.mission.templatesHint')} line>
                {text && !templates.includes(text)
                  ? <ListRow title={tr('m.mission.savePrompt')} accessory="none" onPress={() => { haptic('success'); useBoard.setState({ templates: [...templates, text] }) }} />
                  : null}
                {templates.map((prompt, i) => (
                  <ListRow
                    key={i}
                    title={prompt.split('\n')[0]!}
                    leading={<FileText {...gray} />}
                    accessory="none"
                    trailing={<IconButton icon={X} label={tr('chat.composer.remove', { name: prompt.split('\n')[0]! })} edge="end" onPress={() => dropTemplate(prompt)} />}
                    onPress={() => { haptic('select'); setTasks(prompt) }}
                    onLongPress={() => dropTemplate(prompt)}
                  />
                ))}
              </ListSection>
              <ListSection title={tr('orchestrator.overview.tasks')} line>
                <TextField multiline accessibilityLabel={tr('orchestrator.overview.tasks')} value={tasks} onChangeText={setTasks} hint={tr('m.mission.tasksHint')} />
                <Button label={tr('m.mission.startTasks')} style={s.under} disabled={!list.length || list.some(x => x.startsWith('/'))} onPress={() => ask('tasks')} />
              </ListSection>
            </>
          )
        : null}
    </Sheet>
  )
}

async function runSequence(chat: Thread, prompts: string[]) {
  let previous = chat
  for (const prompt of prompts) {
    const s = useThreads.getState()
    if (s.byId(chat.id) !== previous || s.elsewhere[chat.id] || s.queue[chat.id]?.length || s.replying[chat.id]) return
    await s.send(chat.id, prompt)
    const next = s.byId(chat.id)
    if (!next || next.messages.at(-1)?.outcome !== 'done' || next.messages.filter(m => m.role === 'user').length !== previous.messages.filter(m => m.role === 'user').length + 1) return
    previous = next
  }
}

const useStyles = makeStyles(() => ({
  facts: { gap: space[1], paddingBottom: space[3] },
  fields: { gap: space[3], paddingVertical: space[2] },
  // A button under a field of a list keeps the list's edge itself.
  under: { marginHorizontal: space[4], marginTop: space[2], marginBottom: space[2] },
}))
