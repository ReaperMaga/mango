import { useMemo } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { Thread } from '~/types/chat'
import { useT, type Translate } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { Banner, Button, DRAWN, EmptyState, FolderIcon, ListRow, ListSection, Status, Text } from '@/ui'
import { projectsKey, useEnvs } from '@/state/envs'
import type { ElsewhereRun } from '@/state/threadModel'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { chatCount } from './names'
import { knownProjects } from './places'

/** What goes on in a project, the most urgent of it, as the desktop's sidebar says it on a closed folder. */
export function activityOf(chats: readonly Thread[], elsewhere: Record<string, ElsewhereRun | null | undefined>, tr: Translate) {
  const count = { waiting: 0, error: 0, running: 0 }
  for (const c of chats) {
    const status = elsewhere[c.id]?.status ?? c.status
    if (status === 'waiting' || status === 'error') count[status]++
    else if (status === 'running' || status === 'queued') count.running++
  }
  if (count.waiting) return { text: tr('shell.sidebar.waitingCount', undefined, count.waiting), tone: 'waiting' } as const
  if (count.error) return { text: tr('shell.sidebar.failedCount', { n: count.error }), tone: 'error' } as const
  if (count.running) return { text: tr('shell.sidebar.runningCount', { n: count.running }), tone: 'running' } as const
  return null
}

/**
 * The projects of one environment instance, as folders: name, branch, how many chats, and a second
 * line only while a chat in it works, needs you or failed. Tapping opens the project. Besides the
 * repositories the scan finds, it lists every folder a chat already works in (the desktop opens any
 * folder), recently used first. Opening one that was closed on Home puts it back there.
 */
export function ProjectList({ envId, instance, title, quiet = false, onRetry }: {
  envId: string
  instance: string
  /** "Projects" unless the list needs another heading. */
  title?: string
  /** Its page already says why nothing can be read: show the projects that are known, and nothing else. */
  quiet?: boolean
  onRetry?: () => void
}) {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const key = projectsKey(envId, instance)
  const env = useEnvs(st => st.envs.find(e => e.id === envId) ?? null)
  const scanned = useEnvs(st => st.projects[key])
  const error = useEnvs(st => st.projectErrors[key])
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const fromScan = useMemo(() => new Set((scanned ?? []).map(p => p.path)), [scanned])
  const merged = useMemo(
    () => (env ? knownProjects([{ env, instance }], { [key]: scanned }, threads) : []),
    [env, instance, key, scanned, threads],
  )
  // Still loading only while neither the scan nor a chat names a project.
  const projects = scanned || merged.length ? merged : undefined

  // Top-level, unarchived chats per project path.
  const byPath = useMemo(() => {
    const m = new Map<string, Thread[]>()
    for (const th of Object.values(threads)) {
      if (th.archived || th.parentId) continue
      const list = m.get(th.projectPath)
      if (list) list.push(th)
      else m.set(th.projectPath, [th])
    }
    return m
  }, [threads])

  if (quiet && !projects?.length) return null
  if (error && !projects) {
    return <Banner tone="error" title={tr('m.tools.projectsFailed')} message={sayText(error, tr)} action={onRetry ? <Button label={tr('common.actions.retry')} size="sm" onPress={onRetry} /> : undefined} />
  }
  if (!projects) return <View style={s.loading}><Status label={tr('m.tools.loadingProjects')} tone="busy" /></View>
  if (!projects.length) return <EmptyState title={tr('m.tools.noProjects')} body={tr('m.tools.noProjectsHint')} />
  return (
    <ListSection title={title ?? tr('settings.nav.projects')} footer={error && !quiet ? tr('m.tools.projectsStale', { why: sayText(error, tr) }) : undefined}>
      {projects.map((p) => {
        const chats = byPath.get(p.path) ?? []
        const doing = activityOf(chats, elsewhere, tr)
        const where = p.branch ?? (fromScan.has(p.path) ? tr('git.log.notRepo') : null)
        return (
          <ListRow
            key={p.path}
            title={p.name}
            leading={<FolderIcon />}
            subtitle={doing?.text}
            subtitleTone={doing?.tone}
            detail={chats.length ? String(chats.length) : undefined}
            trailing={p.branch ? <View style={s.branch} {...DRAWN}><Text variant="mono" tone="subtle" numberOfLines={1} ellipsizeMode="middle" style={s.shrink}>{p.branch}</Text></View> : undefined}
            accessibilityHint={[where, chatCount(chats.length)].filter(Boolean).join(', ')}
            onPress={() => { usePrefs.getState().reopenProjects([p.path]); router.push({ pathname: '/project', params: { path: p.path } }) }}
          />
        )
      })}
    </ListSection>
  )
}

const useStyles = makeStyles(() => ({
  loading: { paddingVertical: space[8], alignItems: 'center' },
  branch: { flexShrink: 1, minWidth: 0, maxWidth: 136 },
  shrink: { flexShrink: 1 },
}))
