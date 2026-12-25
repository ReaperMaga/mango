import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ellipsis, ExternalLink, RefreshCw, Unlink } from 'lucide-react-native'
import type { GhCheck } from '~/types/ipc'
import { forgeName, itemNumber, providerOf, siteName } from '~/utils/forge'
import { ChatMissing } from '@/chat/ChatMissing'
import { linkState } from '@/chat/linkState'
import { PullDetail } from '@/chat/PullDetail'
import { PullMerge } from '@/chat/PullMerge'
import { pollDelay, pollWait } from '@/chat/pulls'
import { useT } from '@/i18n'
import { validRef, webUrl } from '@/remote/forge'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { ScreenScroll } from '@/screens/Screen'
import { useLinks } from '@/state/links'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, edge, EmptyState, haptic, icon, IconButton, line, ListRow, ListSection, Sheet, Text } from '@/ui'

/**
 * A pull request (GitLab: merge request) or issue linked to a chat (the desktop's Pull requests tool
 * window with one item open): what GitHub or GitLab says about it, its checks (an Actions job or a
 * GitLab pipeline job opens its log), the description, and for an open one, merging. While on screen
 * and the app is in front it is read again:
 * every 10s while checks run or mergeability is unknown, every minute otherwise, never once merged
 * or closed.
 */
export default function PullScreen() {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { chat: chatId = '', key = '' } = useLocalSearchParams<{ chat: string; key: string }>()
  const chat = useThreads(st => (st.threads[chatId] ? st.rootOf(chatId) : null))
  const link = chat?.links?.find(l => l.key === key) ?? null
  const detail = useLinks(st => st.details[key])
  const [focused, setFocused] = useState(true)
  const [inFront, setInFront] = useState(AppState.currentState === 'active')
  const [menu, setMenu] = useState(false)
  const [asking, setAsking] = useState(false)

  const readable = !!link && validRef(link)
  const projectPath = chat?.projectPath ?? null
  const threadId = chat?.id ?? chatId

  const load = useCallback((force = false, quiet = false) => {
    if (!link || !readable || !projectPath) return
    void useLinks.getState().load(threadId, link, projectPath, force, quiet)
    // `link` stands for its key: its title and state change as it is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, readable, projectPath, threadId])

  useFocusEffect(useCallback(() => {
    setFocused(true)
    load()
    return () => setFocused(false)
  }, [load]))

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setInFront(next === 'active'))
    return () => sub.remove()
  }, [])

  // Keeping it current: only while someone looks at it.
  const delay = pollDelay(detail?.item)
  useEffect(() => {
    if (!focused || !inFront || !detail || detail.loading || delay === null) return
    const id = setTimeout(() => load(true, true), pollWait(delay, detail.fetchedAt, !!detail.error))
    return () => clearTimeout(id)
  }, [focused, inFront, detail, delay, load])

  const item = detail?.item ?? null
  const web = link ? webUrl(link) : null
  const provider = providerOf(link)
  const noun = linkState(item?.kind ?? link?.kind ?? 'pr', undefined, null, provider).noun
  const num = link ? itemNumber({ kind: item?.kind ?? link.kind, number: link.number, provider }) : ''
  const forge = forgeName(provider)
  const site = siteName(provider, link?.host)
  const refreshing = !!(detail?.loading && !detail.quiet && item)
  const mergeable = item?.kind === 'pr' && (item.state === 'open' || item.state === 'draft') ? item : null

  const openWeb = () => { if (web) Linking.openURL(web).catch(() => {}) }
  const openCheck = (c: GhCheck) => {
    if (!c.url) return
    router.push({ pathname: '/check', params: { chat: threadId, key, url: c.url, name: c.name, workflow: c.workflow ?? '' } })
  }
  const unlink = () => {
    if (!link) return
    setMenu(false)
    haptic('warning')
    useThreads.getState().unlink(threadId, link.key)
    router.back()
  }

  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const header = (
    <Stack.Screen
      options={{
        title: link ? tr('links.item.label', { noun, number: num }) : noun,
        headerTitle: () => (
          <View style={s.title} accessibilityRole="header">
            <Text variant="label" numberOfLines={1} tabular>{link ? tr('links.item.label', { noun, number: num }) : noun}</Text>
            {link ? <Text variant="caption" tone="subtle" numberOfLines={1} ellipsizeMode="middle">{link.owner}/{link.repo}</Text> : null}
          </View>
        ),
        headerRight: link
          ? () => (
              <View style={s.headerButtons}>
                {web ? <IconButton icon={ExternalLink} label={tr('links.openOn', { site })} onPress={openWeb} /> : null}
                <IconButton icon={Ellipsis} label={tr('common.actions.more')} onPress={() => { setAsking(false); setMenu(true) }} />
              </View>
            )
          : undefined,
      }}
    />
  )

  if (!chat || !link) {
    return (
      <View style={s.screen}>
        {header}
        {chat
          ? (
              <EmptyState
                title={tr('m.github.unlinked')}
                body={tr('m.github.unlinkedHint')}
                action={<Button label={tr('m.composer.goBack')} onPress={() => router.back()} />}
              />
            )
          : <ChatMissing onBack={() => router.back()} />}
      </View>
    )
  }

  return (
    <View style={s.screen}>
      {header}
      {readable
        ? (
            <ScreenScroll refreshing={refreshing} onRefresh={() => load(true)}>
              <PullDetail link={link} detail={detail} onOpenCheck={openCheck} onRetry={() => load(true)} />
              {projectPath && item?.state === 'merged' && item.baseRef
                ? (
                    <ListSection>
                      <ListRow
                        title={tr('m.github.updateTarget')}
                        subtitle={item.baseRef}
                        subtitleMono
                        onPress={() => router.push({ pathname: '/workspace', params: { path: projectPath, tool: 'git', base: item.baseRef! } })}
                      />
                    </ListSection>
                  )
                : null}
            </ScreenScroll>
          )
        : <EmptyState title={tr('m.github.notReadable')} body={tr('m.github.readable')} />}

      {mergeable && projectPath
        ? (
            <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, space[3]) }]}>
              <PullMerge key={link.key} threadId={threadId} link={link} item={mergeable} projectPath={projectPath} />
            </View>
          )
        : null}

      <Sheet visible={menu} onClose={() => setMenu(false)} title={tr('links.item.label', { noun, number: num })}>
        {asking
          ? (
              <ConfirmBox
                title={tr('m.github.unlinkAsk', { number: num })}
                message={tr('m.github.unlinkBody', { forge })}
                keepLabel={tr('m.github.keepLinked')}
                actionLabel={tr('links.panel.unlink')}
                danger={false}
                onKeep={() => setAsking(false)}
                onConfirm={unlink}
              />
            )
          : (
              <ListSection>
                {web
                  ? <ListRow title={tr('links.openOn', { site })} leading={<ExternalLink {...gray} />} accessory="none" onPress={() => { setMenu(false); openWeb() }} />
                  : null}
                {readable ? <ListRow title={tr('common.actions.refresh')} leading={<RefreshCw {...gray} />} accessory="none" onPress={() => { setMenu(false); load(true) }} /> : null}
                <ListRow title={tr('links.panel.unlink')} leading={<Unlink {...gray} />} accessory="none" onPress={() => { haptic('select'); setAsking(true) }} />
              </ListSection>
            )}
      </Sheet>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  title: { alignItems: 'center', maxWidth: 200 },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },
  bar: { paddingHorizontal: edge.start, paddingTop: space[3], borderTopWidth: line.hair, borderTopColor: t.colors.line, backgroundColor: t.colors.bgCanvas },
}))
