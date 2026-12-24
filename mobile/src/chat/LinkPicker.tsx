import { useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Keyboard, Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { ChevronRight, Link2, RefreshCw } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import type { ForgeProvider, GhRepoLink } from '~/types/ipc'
import { itemNumber, providerOf } from '~/utils/forge'
import { useT } from '@/i18n'
import { useLinkDetails } from '@/screens/useLinkDetails'
import { useLinks } from '@/state/links'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, DRAWN, edge, haptic, height, icon, IconButton, ListSection, SearchField, Sheet, Spinner, Status, Text } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { LINK_ICONS, LINK_STATUS } from './ChatLinks'
import { linkRows, opens, rowLabel, type LinkRow } from './linkRows'

export interface LinkPickerProps {
  visible: boolean
  onClose: () => void
  /** The chat to link to: the one that started it, for a sub-agent's. */
  threadId: string
  projectPath: string
  links: LinkedItem[]
  /** Where the project lives; null: unknown (then the open list, else the links decide the words). */
  home: GhRepoLink | null
  /** Open one item's screen (the sheet closes first). */
  onOpen: (link: LinkedItem) => void
}

/**
 * A chat's pull requests (GitLab: merge requests) and issues, after the desktop's `LinksPicker.vue`: what is linked
 * comes first, then the project's open ones, under one field. A linked row opens its screen, any other is linked by a
 * tap and moves up. A link, `owner/repo#12`, `group/project!12` or a number the list lacks is a row of its own, also
 * while the open ones can't be listed.
 */
export function LinkPicker({ visible, onClose, threadId, projectPath, links, home, onOpen }: LinkPickerProps) {
  const tr = useT()
  const s = useStyles()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The one just linked stands out until something else is done. */
  const [made, setMade] = useState<string | null>(null)
  const going = useRef(false)
  const scroll = useRef<ScrollViewInstance>(null)
  const state = useLinks(st => st.open[projectPath])
  const details = useLinks(st => st.details)
  const read = useLinkDetails(threadId, projectPath, links, visible)

  useEffect(() => {
    if (!visible) return
    setQuery('')
    setError(null)
    setMade(null)
    void useLinks.getState().loadOpen(projectPath)
  }, [visible, projectPath])

  const list = state?.list ?? null
  const where = list ?? home
  const repo = where ? `${where.owner}/${where.repo}` : null
  const provider: ForgeProvider = where?.provider ?? (links.length && links.every(l => providerOf(l) === 'gitlab') ? 'gitlab' : 'github')
  // The rows hold words: `tr` changes with the language.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => linkRows({ links, list, repo, provider, query, live: read.live, details }), [links, list, repo, provider, query, read.live, details, tr])
  const none = !rows.reference && !rows.linked.length && !rows.open.length
  const loading = !!state?.loading || read.loading
  const listError = state?.error ?? null

  const refresh = () => {
    void useLinks.getState().loadOpen(projectPath, true)
    read.refresh()
  }
  const type = (text: string) => { setQuery(text); setError(null); setMade(null) }

  const link = async (row: LinkRow) => {
    if (going.current || !row.reference) return
    going.current = true
    setBusy(row.key)
    setError(null)
    setMade(null)
    try {
      const item = await useLinks.getState().linkByReference(threadId, row.reference)
      haptic('success')
      Keyboard.dismiss()
      setQuery('')
      setMade(item.key)
      AccessibilityInfo.announceForAccessibility(tr('m.github.nowLinked', { number: itemNumber(item), title: item.title ?? '' }))
    } catch (e) {
      haptic('warning')
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      going.current = false
      setBusy(null)
      scroll.current?.scrollTo({ y: 0, animated: true })
    }
  }

  const draw = (row: LinkRow) => (
    <Row
      key={row.key}
      row={row}
      busy={busy === row.key}
      fresh={made === row.key}
      onPress={row.link ? (opens(row) ? () => onOpen(row.link!) : undefined) : () => void link(row)}
    />
  )
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={tr(`links.panel.label.${provider}`)}
      size="large"
      scroll={false}
      action={loading
        ? <View style={s.reading}><Spinner size={icon.small} label={tr(`links.picker.reading.${provider}`)} /></View>
        : <IconButton icon={RefreshCw} label={tr('common.actions.refresh')} onPress={refresh} />}
    >
      <SearchField label={tr(`links.picker.find.${provider}`)} value={query} onChangeText={type} style={s.search} />
      <ScrollView
        ref={scroll}
        style={s.list}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {error ? <Banner tone="error" title={tr('m.github.linkFailed')} message={error} onDismiss={() => setError(null)} style={s.inset} /> : null}

        {rows.reference ? <ListSection line={false}>{draw(rows.reference)}</ListSection> : null}
        {rows.linked.length
          ? (
              <ListSection
                title={tr('links.panel.linked')}
                line={!!rows.reference}
                // The same failure is said once, by the open ones.
                footer={read.error && read.error !== listError ? tr('links.couldNotRefresh', { error: read.error }) : undefined}
              >
                {rows.linked.map(draw)}
              </ListSection>
            )
          : null}
        {rows.open.length
          ? (
              <ListSection title={tr(rows.linked.length ? 'links.state.open' : `links.picker.openList.${provider}`)} line={!!rows.reference || !!rows.linked.length}>
                {rows.open.map(draw)}
              </ListSection>
            )
          : null}

        {listError
          ? (
              <Banner
                tone="error"
                message={`${tr('links.picker.listError', { error: listError })} ${tr('links.picker.linkWorks')}`}
                action={<Button label={tr('common.actions.retry')} size="sm" loading={!!state?.loading} onPress={refresh} />}
                style={s.inset}
              />
            )
          : !list
              ? <Reading label={tr(`links.picker.reading.${provider}`)} />
              : none || (!query.trim() && !list.items.length)
                ? <Text variant="bodySm" tone="muted" accessibilityLiveRegion="polite" style={s.note}>{query.trim() ? tr('m.github.noMatchOpen') : tr('m.github.noneOpen', { repo: repo ?? '' })}</Text>
                : null}
      </ScrollView>
    </Sheet>
  )
}

/** Something is being read, where it will stand: a spinner in the icons' column and what is read. */
export function Reading({ label }: { label: string }) {
  const s = useStyles()
  return (
    <View style={s.wait} accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <View style={s.lead}><Spinner size={icon.small} /></View>
      <Text variant="bodySm" tone="muted" style={s.text}>{label}</Text>
    </View>
  )
}

/** A `ListRow` whose title and number show what the search matched, as the desktop marks it. */
function Row({ row, busy, fresh, onPress }: { row: LinkRow; busy: boolean; fresh: boolean; onPress?: () => void }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const first = t.type.bodySm.lineHeight * useTextGrowth()
  const Icon = row.look ? LINK_ICONS[row.look.icon] : Link2
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const known = !!row.link?.state && !!row.look
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={rowLabel(row)}
      accessibilityHint={row.link ? undefined : tr('links.panel.linkToChat')}
      accessibilityState={{ busy, selected: fresh || undefined }}
      style={s.row}
    >
      {({ pressed }) => (
        <>
          {pressed || fresh ? <View style={[s.fill, fresh && s.fresh]} /> : null}
          <View style={[s.lead, { height: first }]}><Icon {...gray} /></View>
          <View style={s.text}>
            <Text variant="bodySm" numberOfLines={2}>
              {row.title.map((seg, i) => (seg.hit ? <Text key={i} variant="bodySm" tone="accent">{seg.text}</Text> : seg.text))}
            </Text>
            <Text variant="caption" tone="subtle" numberOfLines={2} tabular>
              {row.number
                ? (
                    <>
                      {row.number.slice(0, 1)}
                      <Text variant="caption" tone="accent" tabular>{row.number.slice(1, 1 + row.hit)}</Text>
                      {row.number.slice(1 + row.hit)}
                    </>
                  )
                : null}
              {row.meta.map((m, i) => (
                <Text key={i} variant="caption" tone="subtle">
                  {i || row.number ? ' · ' : ''}
                  <Text variant="caption" tone={m.tone ?? 'subtle'}>{m.text}</Text>
                </Text>
              ))}
            </Text>
          </View>
          <View style={[s.end, { minHeight: first }]} {...DRAWN}>
            {known ? <Status label={row.look!.word} tone={LINK_STATUS[row.look!.tone]} /> : null}
            {busy ? <Spinner size={icon.small} /> : row.link ? (onPress ? <ChevronRight {...gray} /> : null) : row.look ? <Link2 {...gray} /> : null}
          </View>
        </>
      )}
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  search: { marginHorizontal: edge.start, marginBottom: space[2] },
  reading: { width: height.row, height: height.row, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1 },
  content: { gap: space[2], paddingTop: space[1], paddingBottom: space[4] },
  inset: { marginHorizontal: edge.start },
  note: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  wait: { flexDirection: 'row', alignItems: 'center', gap: edge.text - edge.start - icon.size, minHeight: height.row, paddingHorizontal: edge.start },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: edge.text - edge.start - icon.size,
    minHeight: height.row2,
    paddingHorizontal: edge.start,
    paddingVertical: (height.row2 - t.type.bodySm.lineHeight - t.type.caption.lineHeight) / 2,
  },
  fill: { position: 'absolute', top: 0, bottom: 0, left: edge.fill, right: edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgHover },
  fresh: { backgroundColor: t.colors.bgActive },
  lead: { width: icon.size, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  end: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexShrink: 0, maxWidth: '45%', alignSelf: 'center' },
}))
