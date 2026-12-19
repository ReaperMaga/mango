import { useState } from 'react'
import { View } from 'react-native'
import type { Thread } from '~/types/chat'
import { Button, ButtonRow, ListRow, ListSection, Segmented, Sheet, TextField } from '@/ui'
import { space } from '@/theme'
import { plainText } from '@/chat/find'
import { isBusy, readOnlyChat } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { useBoard } from './settings'
import { topics, usageReport, type Group } from './organizer'

export function BoardTools({ chats, tag, select, close }: {
  chats: Thread[]; tag: string; select: (tag: string) => void; close: () => void
}) {
  const [period, setPeriod] = useState('7')
  const { group, marks } = useBoard()
  const tags = [...new Set(chats.flatMap(c => topics(c, marks[c.id])))].sort()
  const report = usageReport(chats, Number(period), group, Date.now())
  return <Sheet visible title="Board settings" onClose={close}>
    <View style={{ gap: space[4] }}>
      <ListSection title="Group by">
        {(['Status', 'Project', 'Agent', 'Model', 'Team'] as Group[]).map(value =>
          <ListRow key={value} title={value} accessory={group === value ? 'check' : 'none'} onPress={() => useBoard.setState({ group: value })} />)}
      </ListSection>
      <ListSection title="Reported usage" footer="Only reported charges are included. Historical replies use the current chat model.">
        <Segmented label="Period" value={period} onChange={setPeriod} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
        {report.map(([name, value]) => <ListRow key={name} title={name} subtitle={value} />)}
        {!report.length ? <ListRow title="No usage reported" /> : null}
      </ListSection>
      <ListSection title="Filter by tag">
        {['', ...tags].map(value => <ListRow key={value} title={value || 'All tags'} accessory={value === tag ? 'check' : 'none'}
          onPress={() => { select(value); close() }} />)}
      </ListSection>
    </View>
  </Sheet>
}

export function ChatTools({ chat, close, open, remote }: {
  chat: Thread; close: () => void; open: () => void; remote: boolean
}) {
  const { marks, mark, templates } = useBoard()
  const m = marks[chat.id] ?? {}
  const [confirm, setConfirm] = useState('')
  const store = useThreads.getState()
  const writable = !remote && !readOnlyChat(chat)
  const last = chat.messages.findLast(msg => msg.role === 'user' && !msg.fromAgent)
  const text = last && !last.attachments?.length ? plainText(last).trim() : ''
  const idle = writable && !isBusy(chat)
  const [tasks, setTasks] = useState('')
  const list = tasks.split(/^---\s*$/m).map(s => s.trim()).filter(Boolean)
  const run = (action: string, fn: () => void) => {
    if (confirm !== action) return setConfirm(action)
    if (store.byId(chat.id) === chat && !useThreads.getState().elsewhere[chat.id]) fn()
    close()
  }
  return <Sheet visible size="large" title={chat.title} onClose={close}>
    <View style={{ gap: space[4] }}>
      <ButtonRow>
        <Button label={m.pin ? 'Unpin' : 'Pin'} onPress={() => mark(chat.id, { pin: !m.pin })} />
        {writable && isBusy(chat) ? <Button label={confirm === 'stop' ? 'Confirm stop' : 'Stop'} variant="danger"
          onPress={() => run('stop', () => store.stop(chat.id))} /> : null}
        {idle && chat.status === 'error' && text ? <Button label={confirm === 'retry' ? 'Confirm retry' : 'Retry'}
          onPress={() => run('retry', () => void store.send(chat.id, text))} /> : null}
        <Button label="Open" onPress={open} />
      </ButtonRow>
      <ListSection title="Recent messages">
        {chat.messages.slice(-6).map(msg => <ListRow key={msg.id} title={msg.role === 'user' ? 'You' : 'Agent'}
          subtitle={plainText(msg).slice(0, 12000) || 'No text'} subtitleLines={5} />)}
      </ListSection>
      <Segmented label="Priority" value={m.priority ?? 'Normal'} onChange={priority => mark(chat.id, { priority })}
        options={(['Low', 'Normal', 'High'] as const).map(value => ({ value, label: value }))} />
      <TextField label="Tags, separated by commas" value={m.tags ?? topics(chat).join(', ')} onChangeText={tags => mark(chat.id, { tags })} />
      <TextField label="Private note on this device" multiline value={m.note ?? ''} onChangeText={note => mark(chat.id, { note })} />
      <ListSection title="On this device">
        <ListRow title="Detect tags automatically" accessory={m.tags === undefined ? 'check' : 'none'}
          onPress={() => mark(chat.id, { tags: m.tags === undefined ? topics(chat).join(', ') : undefined })} />
        <ListRow title="Pin when a run fails" accessory={m.autoPin ? 'check' : 'none'} onPress={() => mark(chat.id, { autoPin: !m.autoPin })} />
        <ListRow title={(m.until ?? 0) > Date.now() ? 'Cancel reminder' : 'Remind me here in an hour'} accessory="none"
          onPress={() => mark(chat.id, { until: (m.until ?? 0) > Date.now() ? undefined : Date.now() + 3600000 })} />
      </ListSection>
      {idle ? <>
        <ListSection title="Prompt templates" footer="Stored on this device. Avoid secrets. Long press to remove.">
          {text && !templates.includes(text) ? <ListRow title="Save last prompt" onPress={() => useBoard.setState({ templates: [...templates, text] })} /> : null}
          {templates.map((prompt, i) => <ListRow key={i} title={prompt} onPress={() => setTasks(prompt)}
            onLongPress={() => useBoard.setState({ templates: templates.filter(t => t !== prompt) })} />)}
        </ListSection>
        <TextField multiline label="Tasks" value={tasks} onChangeText={v => { setTasks(v); setConfirm('') }}
          hint="Separate prompts with --- on its own line. Each successful answer starts the next task and uses quota. Keep Mango open." />
        <Button disabled={!list.length || list.some(x => x.startsWith('/'))} label={confirm === 'tasks' ? 'Confirm start' : 'Start tasks'}
          onPress={() => run('tasks', () => void runSequence(chat, list))} />
      </> : null}
    </View>
  </Sheet>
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
