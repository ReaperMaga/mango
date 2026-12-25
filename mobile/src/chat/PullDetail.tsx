import { useState, type ReactNode } from 'react'
import { Linking, View } from 'react-native'
import { ExternalLink } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import type { GhCheck } from '~/types/ipc'
import { forgeName, itemNumber, providerOf } from '~/utils/forge'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import type { LinkDetail } from '@/state/links'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, DRAWN, edge, icon, ListRow, ListSection, Status, Text } from '@/ui'
import { ChatMarkdown } from './ChatMarkdown'
import { LINK_STATUS } from './ChatLinks'
import { linkState } from './linkState'
import { checkLink, checkSummary, isJobUrl, openedText, reviewWord, sortChecks } from './pulls'
import { runState } from './runState'
import { useNow } from './time'

export interface PullDetailProps {
  link: LinkedItem
  detail: LinkDetail | undefined
  /** A GitHub Actions or GitLab CI job: its log opens in the app. */
  onOpenCheck: (check: GhCheck) => void
  /** Reads it again, after an error. */
  onRetry: () => void
}

/**
 * One pull request, merge request or issue (the desktop's `LinksItem.vue`): its title and state, who opened it, its
 * branches, size, review (GitLab: approval) and labels, its checks (GitLab: the pipeline's jobs), then the description.
 * The description is GitHub's or GitLab's Markdown drawn by `ChatMarkdown`: no HTML, http(s) links only, no pictures
 * fetched from the web.
 */
export function PullDetail({ link, detail, onOpenCheck, onRetry }: PullDetailProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const now = useNow()
  const item = detail?.item ?? null
  const provider = providerOf(item ?? link)
  const forge = forgeName(provider)
  const kind = item?.kind ?? link.kind
  const look = linkState(kind, item?.state ?? link.state, item?.stateReason, provider)
  const title = item?.title || link.title || tr('links.item.label', { noun: look.noun, number: itemNumber({ kind, number: link.number, provider }) })

  const said = item
    ? [openedText(item.author?.login ?? tr('links.item.someone'), item.createdAt, now), item.comments ? tr('links.item.comments', undefined, item.comments) : null].filter(Boolean).join(' · ')
    : null

  const runs = item ? sortChecks(item.checkRuns) : []
  const summary = item ? checkSummary(item) : null
  // The list opens by itself while anything is not green; the person's own choice sticks.
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? summary?.tone !== 'success'
  const review = item?.reviewDecision ? reviewWord(item.reviewDecision) : null
  const sized = !!item && (item.additions !== null || item.deletions !== null)

  const openCheck = (c: GhCheck) => {
    if (isJobUrl(c.url)) return onOpenCheck(c)
    const url = checkLink(c.url)
    if (url) Linking.openURL(url).catch(() => {})
  }

  return (
    <>
      <View style={s.head}>
        <Text variant="headline" selectable accessibilityRole="header">{title}</Text>
        <View style={s.meta}>
          {item || link.state ? <Status label={look.word} tone={LINK_STATUS[look.tone]} /> : null}
          {said ? <Text variant="caption" tone="subtle" style={s.said}>{said}</Text> : null}
        </View>
      </View>

      {detail?.error
        ? (
            <Banner
              tone="error"
              message={item ? tr('links.couldNotRefresh', { error: sayText(detail.error, tr) }) : sayText(detail.error, tr)}
              action={<Button label={tr('common.actions.retry')} size="sm" loading={detail.loading} onPress={onRetry} />}
            />
          )
        : null}
      {!item && detail?.loading ? <Status label={tr('links.reading', { forge })} tone="busy" /> : null}

      {item && (item.headRef || item.baseRef || sized || review || item.labels.length || (summary && !runs.length))
        ? (
            <ListSection>
              {item.headRef ? <Fact label={tr('links.item.branch')}><Value mono>{item.headRef}</Value></Fact> : null}
              {item.baseRef ? <Fact label={tr('links.item.base')}><Value mono>{item.baseRef}</Value></Fact> : null}
              {sized
                ? (
                    <Fact label={tr('links.item.changes')}>
                      <Text variant="bodySm" tone="muted" tabular style={s.value}>
                        <Text variant="bodySm" tabular style={{ color: t.colors.diffAddFg }}>+{item.additions ?? 0}</Text>
                        {' '}
                        <Text variant="bodySm" tabular style={{ color: t.colors.diffDelFg }}>−{item.deletions ?? 0}</Text>
                        {item.changedFiles !== null ? ` ${tr('links.item.inFiles', undefined, item.changedFiles)}` : ''}
                      </Text>
                    </Fact>
                  )
                : null}
              {review ? <Fact label={tr(`links.item.review.${provider}`)}><Text variant="bodySm" tone={review.tone} style={s.value}>{review.word}</Text></Fact> : null}
              {summary && !runs.length
                ? <Fact label={tr(`links.item.checks.${provider}`)}><Status {...status(summary.tone)} /></Fact>
                : null}
              {item.labels.length ? <Fact label={tr('links.item.labels')}><Value>{item.labels.map(l => l.name).join(', ')}</Value></Fact> : null}
            </ListSection>
          )
        : null}

      {summary && runs.length
        ? (
            <ListSection
              title={`${tr(`links.item.checks.${provider}`)} · ${summary.text}`}
              folded={!open}
              onToggleFold={() => setChoice(!open)}
            >
              {runs.map((c, i) => {
                const job = isJobUrl(c.url)
                const away = !job && !!checkLink(c.url)
                const state = runState(c.state)
                const sub = [c.workflow ?? c.description, c.required ? tr('links.item.required') : null].filter(Boolean).join(' · ')
                return (
                  <ListRow
                    key={`${c.workflow}/${c.name}/${i}`}
                    title={c.name}
                    titleLines={2}
                    subtitle={sub || undefined}
                    trailing={(
                      <View style={s.state} {...(job || away ? DRAWN : null)}>
                        <Status label={state.word} tone={state.tone} />
                        {away ? <ExternalLink size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /> : null}
                      </View>
                    )}
                    accessory={job ? 'chevron' : 'none'}
                    accessibilityLabel={[`${state.word}: ${c.name}`, sub].filter(Boolean).join(', ')}
                    accessibilityHint={job ? tr('m.github.opensLog') : away ? tr('m.github.opensBrowser') : undefined}
                    onPress={job || away ? () => openCheck(c) : undefined}
                  />
                )
              })}
            </ListSection>
          )
        : null}

      {item
        ? (
            <ListSection>
              <View style={s.description}>
                {item.body.trim()
                  ? <ChatMarkdown text={item.body} />
                  : <Text variant="bodySm" tone="subtle">{tr('links.item.noDescription')}</Text>}
              </View>
            </ListSection>
          )
        : null}
    </>
  )
}

const status = (tone: 'success' | 'failure' | 'pending') => {
  const { word, tone: dot } = runState(tone)
  return { label: word, tone: dot }
}

/** One fact: its name at the start of the row, the value at its end. */
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <ListRow title={label} titleTone="muted" trailing={children} />

function Value({ mono, children }: { mono?: boolean; children: string }) {
  const s = useStyles()
  return (
    <Text variant={mono ? 'mono' : 'bodySm'} numberOfLines={mono ? 1 : 3} ellipsizeMode={mono ? 'middle' : 'tail'} selectable style={s.value}>{children}</Text>
  )
}

const useStyles = makeStyles(() => ({
  head: { gap: space[1] },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[1] },
  said: { flexShrink: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  state: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  description: { paddingHorizontal: edge.start, paddingVertical: space[2] },
}))
