import { useMemo, useState } from 'react'
import { useRouter } from 'expo-router'
import { ArchiveRestore, MessageSquare, Trash2 } from 'lucide-react-native'
import { AGENTS, type Thread } from '~/types/chat'
import { ChatMissing } from '@/chat/ChatMissing'
import { chatTitle } from '@/chat/texts'
import { shortAgo, useNow } from '@/chat/time'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { EmptyState, haptic, icon, ListRow, ListSection, Select, Sheet, Status } from '@/ui'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { placeOf, projectName } from '@/screens/names'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { isBusy } from '@/state/threadModel'
import { useThreads } from '@/state/threads'

/** Settings > Archive (the desktop's `SettingsArchive`): every archived chat, newest first, to bring back, read or delete. */
export default function ArchiveSettings() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const now = useNow()
  const threads = useThreads(st => st.threads)
  const loaded = useThreads(st => st.loaded)
  const envs = useEnvs(st => st.envs)
  /** '' is every project. */
  const [project, setProject] = useState('')
  /** The chat its sheet is about; it stays while the sheet slides away. */
  const [picked, setPicked] = useState<Thread | null>(null)
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)

  const archived = useMemo(
    () => Object.values(threads).filter(c => c.archived && !c.parentId).sort((a, b) => b.updatedAt - a.updatedAt),
    [threads],
  )
  const projects = useMemo(
    () => [...new Set(archived.map(c => c.projectPath))].sort((a, b) => projectName(a).localeCompare(projectName(b))),
    [archived],
  )
  // A filter whose last chat was restored or deleted falls back to every project.
  const from = projects.includes(project) ? project : ''
  const shown = from ? archived.filter(c => c.projectPath === from) : archived
  const placeIn = (path: string) => placeOf(path, envs.find(e => path.startsWith(`env://${e.id}/`)) ?? null)

  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const close = () => setOpen(false)
  const restore = (id: string) => {
    useThreads.getState().unarchive(id)
    haptic('success')
    close()
  }
  const remove = (id: string) => {
    close()
    useThreads.getState().remove(id)
  }
  const busy = !!picked && isBusy(threads[picked.id] ?? picked)

  return (
    <SettingsPage id="archive">
      {projects.length > 1
        ? (
            <Select
              label={tr('settings.archive.showFrom')}
              options={[{ value: '', label: tr('settings.archive.allProjects') }, ...projects.map(path => ({ value: path, label: projectName(path), hint: placeIn(path) }))]}
              value={from}
              onChange={setProject}
            />
          )
        : null}

      {!loaded
        ? <Status label={tr('common.actions.loading')} tone="busy" />
        : shown.length
          ? (
              <ListSection>
                {shown.map(c => (
                  <ListRow
                    key={c.id}
                    title={chatTitle(c.title)}
                    subtitle={`${projectName(c.projectPath)} · ${AGENTS[c.agent].name}`}
                    subtitleLines={2}
                    detail={shortAgo(c.updatedAt, now)}
                    onPress={() => { setPicked(c); setAsking(false); setOpen(true) }}
                  />
                ))}
              </ListSection>
            )
          : <ChatMissing gone={<EmptyState title={tr('settings.archive.emptyTitle')} body={tr('m.device.archivedHint')} />} />}

      <Sheet visible={open} onClose={close} title={picked ? chatTitle(picked.title) : undefined}>
        {!picked
          ? null
          : asking
            ? (
                <ConfirmBox
                  title={tr('settings.archive.deleteTitle')}
                  message={`${tr('settings.archive.deleteBody', { title: chatTitle(picked.title) })} ${tr('m.tools.deleteEverywhere')}`}
                  actionLabel={tr('settings.archive.delete')}
                  onKeep={() => setAsking(false)}
                  onConfirm={() => remove(picked.id)}
                />
              )
            : (
                <ListSection footer={busy ? tr('m.tools.deleteBusy') : undefined}>
                  <ListRow title={tr('settings.archive.restore')} leading={<ArchiveRestore {...gray} />} accessory="none" onPress={() => restore(picked.id)} />
                  <ListRow
                    title={tr('common.actions.open')}
                    leading={<MessageSquare {...gray} />}
                    onPress={() => { close(); router.push({ pathname: '/chat/[id]', params: { id: picked.id } }) }}
                  />
                  <ListRow
                    title={tr('settings.archive.delete')}
                    destructive
                    disabled={busy}
                    leading={<Trash2 {...gray} />}
                    accessory="none"
                    onPress={() => {
                      if (!usePrefs.getState().confirmDelete) return remove(picked.id)
                      haptic('warning')
                      setAsking(true)
                    }}
                  />
                </ListSection>
              )}
      </Sheet>
    </SettingsPage>
  )
}
