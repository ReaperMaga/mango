import { useEffect, useState, type ComponentType } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, CircleCheck, CircleDot, CircleSlash, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, Link2, type LucideProps } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import type { ForgeProvider } from '~/types/ipc'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { useT } from '@/i18n'
import { validRef } from '@/remote/forge'
import type { GhState } from '@/remote/github'
import { makeStyles, space, useTheme, type Colors } from '@/theme'
import { Button, ButtonRow, DRAWN, edge, haptic, height, icon, line, ListRow, ListSection, Sheet, Spinner, Status, Text, TextField, type StatusTone } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { linkState, type LinkIcon, type LinkTone } from './linkState'

/** The state marks, as the desktop's `linkState.ts` picks them. */
export const LINK_ICONS: Record<LinkIcon, ComponentType<LucideProps>> = {
  'pr': GitPullRequest,
  'pr-draft': GitPullRequestDraft,
  'pr-merged': GitMerge,
  'pr-closed': GitPullRequestClosed,
  'issue': CircleDot,
  'issue-done': CircleCheck,
  'issue-skipped': CircleSlash,
}

/** A state's ink, in the text grade. Open and merged are good news, closed without merging is not (the desktop's `linkTone`). */
export const LINK_TONE_COLORS: Record<LinkTone, keyof Colors> = {
  running: 'ripeDoneFg',
  queued: 'fgSubtle',
  done: 'ripeDoneFg',
  error: 'ripeErrorFg',
  idle: 'fgSubtle',
}
/** The same for a dot and a word. */
const STATUS: Record<LinkTone, StatusTone> = { running: 'good', queued: 'idle', done: 'good', error: 'bad', idle: 'idle' }

/** How many items the bar names before it says "+N"; large text leaves room for one. */
const BAR_ITEMS = 2
/** The size of the bar's words from which two items do not fit side by side. */
const LARGE = 16

export interface ChatLinksBarProps {
  links: LinkedItem[]
  onPress: () => void
}

/**
 * One line under the chat's header while it has linked pull requests (GitLab: merge requests) or issues: each one's
 * number and state, and the title when there is one alone. Tapping it opens the item when there is one, else the list
 * (`ChatLinksSheet`).
 */
export function ChatLinksBar({ links, onPress }: ChatLinksBarProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  // The phone's text size on top of the one picked in Settings.
  const large = t.type.caption.fontSize * useTextGrowth() > LARGE
  if (!links.length) return null
  const shown = links.slice(0, large ? 1 : BAR_ITEMS)
  const more = links.length - shown.length
  const said = links.map((l) => {
    const look = linkState(l.kind, l.state, null, providerOf(l))
    return [tr('links.item.label', { noun: look.noun, number: itemNumber(l) }), l.state ? look.word : null, links.length === 1 ? l.title : null].filter(Boolean).join(', ')
  }).join('; ')
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tr('links.panel.linked')}: ${said}`}
      style={({ pressed }) => [s.bar, pressed && s.pressed]}
    >
      <View style={s.items} {...DRAWN}>
        {shown.map((l) => {
          const look = linkState(l.kind, l.state, null, providerOf(l))
          const Icon = LINK_ICONS[look.icon]
          return (
            <View key={l.key} style={[s.item, links.length === 1 && s.only]}>
              <Icon {...gray} />
              <Text variant="caption" tone="muted" tabular numberOfLines={1}>{itemNumber(l)}</Text>
              {links.length === 1 && l.title ? <Text variant="caption" numberOfLines={1} style={s.title}>{l.title}</Text> : null}
              {l.state ? <Status label={look.word} tone={STATUS[look.tone]} style={s.state} /> : null}
            </View>
          )
        })}
        {more ? <Text variant="caption" tone="subtle" tabular>+{more}</Text> : null}
      </View>
      <ChevronRight {...gray} />
    </Pressable>
  )
}

export interface ChatLinksSheetProps {
  visible: boolean
  onClose: () => void
  links: LinkedItem[]
  /** Where the chat's project lives, for the words ("Merge requests" on GitLab); null: unknown (then the links decide). */
  provider?: ForgeProvider | null
  /** What GitHub or GitLab said just now, by link key (newer than the title and state saved on the link). */
  live: Record<string, GhState>
  /** Reading the latest from GitHub or GitLab. */
  loading: boolean
  /** Why the latest could not be read; the saved titles and states still show. */
  error: string | null
  /** Open one item's screen (the sheet closes first). */
  onOpen: (link: LinkedItem) => void
  /** Link the item a reference names; rejects with a message to show under the field. */
  onLink: (reference: string) => Promise<LinkedItem>
}

/**
 * The pull requests (GitLab: merge requests) and issues linked to the chat (the chat's own part of the desktop's Pull
 * requests tab): title, repository and number, state. Each opens its own screen; ones on neither github.com nor a
 * GitLab server are listed but not opened. Below them, a field links one by hand.
 */
export function ChatLinksSheet({ visible, onClose, links, provider, live, loading, error, onOpen, onLink }: ChatLinksSheetProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  // The project's forge names things; without it, GitLab when every link is on GitLab.
  const forge: ForgeProvider = provider ?? (links.length && links.every(l => providerOf(l) === 'gitlab') ? 'gitlab' : 'github')
  const words = WORDS[forge]
  const site = links.every(l => providerOf(l) === forge) ? forgeName(forge) : tr('m.tools.and', { a: 'GitHub', b: 'GitLab' })
  const [adding, setAdding] = useState(false)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  // Opening with nothing linked goes straight to the field; a half-typed link does not outlive the sheet.
  useEffect(() => {
    if (visible) {
      setAdding(!links.length)
    } else {
      setReference('')
      setAddError(null)
    }
    // Only on opening and closing: linking one while open must not close the field under the person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const submit = async () => {
    if (!reference.trim() || busy) return
    setBusy(true)
    setAddError(null)
    try {
      const link = await onLink(reference)
      haptic('success')
      setReference('')
      setAdding(false)
      onOpen(link)
    } catch (e) {
      setAddError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={tr(`links.panel.label.${forge}`)}
      action={loading ? <Spinner size={icon.small} label={tr('links.reading', { forge: site })} /> : undefined}
    >
      {links.length
        ? (
            <ListSection footer={error ? tr('links.couldNotRefresh', { error }) : undefined}>
              {links.map((l) => {
                const now = live[l.key]
                const look = linkState(now?.kind ?? l.kind, now?.state ?? l.state, now?.stateReason, providerOf(l))
                const Icon = LINK_ICONS[look.icon]
                const known = !!(now?.state ?? l.state)
                const where = `${l.owner}/${l.repo} ${itemNumber(l)}`
                const opens = validRef(l)
                const title = now?.title ?? l.title ?? tr('links.item.label', { noun: look.noun, number: itemNumber(l) })
                return (
                  <ListRow
                    key={l.key}
                    title={title}
                    titleLines={3}
                    subtitle={where}
                    subtitleLines={2}
                    leading={<Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                    trailing={known ? <View {...(opens ? DRAWN : null)}><Status label={look.word} tone={STATUS[look.tone]} /></View> : undefined}
                    accessibilityLabel={[title, known ? look.word : null, where].filter(Boolean).join(', ')}
                    onPress={opens ? () => onOpen(l) : undefined}
                  />
                )
              })}
            </ListSection>
          )
        : <Text variant="bodySm" tone="muted" style={s.empty}>{tr(words.none)}</Text>}

      {adding
        ? (
            <View style={s.add}>
              <TextField
                label={tr(words.ref)}
                value={reference}
                onChangeText={(v) => { setReference(v); if (addError) setAddError(null) }}
                placeholder={tr(words.shape)}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                keyboardType="url"
                returnKeyType="go"
                onSubmitEditing={submit}
                autoFocus={!!links.length}
                error={addError}
                hint={tr(words.hint)}
              />
              <ButtonRow>
                <Button label={tr('links.panel.linkToChat')} variant="primary" loading={busy} disabled={!reference.trim()} onPress={submit} />
                {links.length ? <Button label={tr('common.actions.cancel')} variant="ghost" disabled={busy} onPress={() => { setAdding(false); setReference(''); setAddError(null) }} /> : null}
              </ButtonRow>
            </View>
          )
        : (
            <ListSection>
              <ListRow
                title={tr(words.link)}
                titleLines={2}
                leading={<Link2 size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                accessory="none"
                onPress={() => setAdding(true)}
              />
            </ListSection>
          )}
    </Sheet>
  )
}

/** GitLab has merge requests: whole sentences for each forge, since the nouns decline. */
const WORDS = {
  github: { none: 'm.github.noLinksGithub', link: 'm.github.linkGithub', ref: 'm.github.refGithub', shape: 'm.github.refShapeGithub', hint: 'm.github.refHintGithub' },
  gitlab: { none: 'm.github.noLinksGitlab', link: 'm.github.linkGitlab', ref: 'm.github.refGitlab', shape: 'm.github.refShapeGitlab', hint: 'm.github.refHintGitlab' },
} as const

const useStyles = makeStyles(t => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: height.row,
    paddingHorizontal: edge.start,
    borderBottomWidth: line.hair,
    borderBottomColor: t.colors.line,
  },
  pressed: { backgroundColor: t.colors.bgHover },
  items: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[4] },
  item: { flexDirection: 'row', alignItems: 'center', gap: edge.text - edge.start - icon.size, flexShrink: 1, minWidth: 0 },
  only: { flex: 1 },
  title: { flex: 1, minWidth: 0 },
  state: { flexShrink: 0 },
  empty: { paddingVertical: space[2] },
  add: { gap: space[3], paddingTop: space[3], paddingBottom: space[2] },
}))
