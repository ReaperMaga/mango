import type { ComponentType } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight, CircleCheck, CircleDot, CircleSlash, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideProps } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import { itemNumber, providerOf } from '~/utils/forge'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { DRAWN, edge, height, icon, line, Status, Text, type StatusTone } from '@/ui'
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

/** A state as a dot and a word. Open and merged are good news, closed without merging is not (the desktop's `linkTone`). */
export const LINK_STATUS: Record<LinkTone, StatusTone> = { running: 'good', queued: 'idle', done: 'good', error: 'bad', idle: 'idle' }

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
 * (`LinkPicker`).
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
              {l.state ? <Status label={look.word} tone={LINK_STATUS[look.tone]} style={s.state} /> : null}
            </View>
          )
        })}
        {more ? <Text variant="caption" tone="subtle" tabular>+{more}</Text> : null}
      </View>
      <ChevronRight {...gray} />
    </Pressable>
  )
}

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
}))
