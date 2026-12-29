import { useState } from 'react'
import type { Thread } from '~/types/chat'
import { ThreadRow } from '@/chat'
import { chatTitle } from '@/chat/texts'
import { useT } from '@/i18n'
import { needsIn } from '@/slices/line'
import { useThreads } from '@/state/threads'
import { ListRow, ListSection, RipenessDot, Sheet, haptic } from '@/ui'
import { projectName } from './names'
import { isSlices, type AnyRun } from './projectRows'
import { RunRow, runTitle } from './ProjectTree'

/**
 * How much waits for the person in every project, as one row over Home's folders (the desktop's `AppActivity.vue`). The
 * chats themselves are listed in their projects. One thing opens at once; several open a list first. Nothing is shown
 * while nothing waits.
 */
export function NeedsYou({ chats, runs, now, onOpen, onRun }: {
  chats: readonly Thread[]
  runs: readonly AnyRun[]
  now: number
  onOpen: (id: string) => void
  onRun: (run: AnyRun) => void
}) {
  const tr = useT()
  const elsewhere = useThreads(st => st.elsewhere)
  const [listed, setListed] = useState(false)
  // A run of slices says how many things wait in it, though it is one row.
  const count = chats.length + runs.reduce((n, run) => n + (isSlices(run) ? needsIn(run) : 1), 0)
  const one = chats.length + runs.length === 1 ? { chat: chats[0], run: runs[0] } : null
  const close = () => setListed(false)
  const press = () => {
    haptic('select')
    if (one?.run) onRun(one.run)
    else if (one?.chat) onOpen(one.chat.id)
    else setListed(true)
  }
  if (!chats.length && !runs.length) return null
  return (
    <>
      <ListSection>
        <ListRow
          title={tr('shell.activity.needs', {}, count)}
          strong
          titleTone="waiting"
          leading={<RipenessDot status="waiting" />}
          accessibilityHint={one ? (one.run ? runTitle(one.run, tr) : chatTitle(one.chat!.title)) : tr('shell.activity.title')}
          onPress={press}
        />
      </ListSection>
      <Sheet visible={listed} onClose={close} title={tr('shell.activity.title')}>
        <ListSection>
          {runs.map(run => <RunRow key={run.id} run={run} now={now} needsYou projectName={projectName(run.projectPath)} onPress={() => { close(); onRun(run) }} />)}
          {chats.map(c => <ThreadRow key={c.id} thread={c} elsewhere={elsewhere[c.id]} now={now} projectName={projectName(c.projectPath)} onPress={() => { close(); onOpen(c.id) }} />)}
        </ListSection>
      </Sheet>
    </>
  )
}
