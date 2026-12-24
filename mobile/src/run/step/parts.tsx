import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { Attachment } from '~/types/chat'
import { baseName } from '~/utils/paths'
import { redactCredentials } from '~/utils/runRedaction'
import type { Capture } from '~/utils/runWorkspace'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { makeStyles, space, useTheme } from '@/theme'
import { edge, icon, ListRow, ListSection, RipenessDot, Text, type DotStatus } from '@/ui'
import { RunPicture } from '../RunPicture'

/** What the groups of a step's page are made of. */

export const Count = ({ children }: { children: string | number }) => <Text variant="caption" tone="subtle" tabular>{children}</Text>

/** The name of what the page is about, and where it belongs. */
export function Head({ title, under, status }: { title: string; under: string; status: DotStatus }) {
  const s = useStyles()
  const t = useTheme()
  return (
    <View style={s.head}>
      <View style={[s.dot, { height: t.type.headline.lineHeight }]}><RipenessDot status={status} /></View>
      <View style={s.grow}>
        <Text variant="headline" accessibilityRole="header" selectable>{title}</Text>
        {under ? <Text variant="caption" tone="subtle">{under}</Text> : null}
      </View>
    </View>
  )
}

/** Words of the team's or the person's, as they wrote them. */
export function Words({ title, text }: { title: string; text: string | null | undefined }) {
  const s = useStyles()
  if (!text) return null
  return <ListSection title={title}><Text variant="chat" selectable style={s.inset}>{redactCredentials(text)}</Text></ListSection>
}

/** An agent's or a person's Markdown. Pictures only from the run's environment (`path`); null: none. */
export function Report({ title, text, path }: { title: string; text: string | null | undefined; path: string | null }) {
  const s = useStyles()
  if (!text) return null
  return <ListSection title={title}><View style={s.inset}><ChatMarkdown text={redactCredentials(text)} base={path} /></View></ListSection>
}

/** Plain sentences in a group. */
export const Note = ({ children, tone = 'fg' }: { children: string; tone?: 'fg' | 'muted' | 'subtle' | 'waiting' | 'error' }) => {
  const s = useStyles()
  return <Text variant="bodySm" tone={tone} selectable style={s.inset}>{children}</Text>
}

export function Pictures({ title, shots, path, side }: { title: string; shots: readonly Capture[]; path: string; side: (id: string) => string }) {
  const s = useStyles()
  if (!shots.length) return null
  return (
    <ListSection title={title} aside={<Count>{shots.length}</Count>}>
      <View style={[s.inset, s.pictures]}>
        {shots.map(x => (
          <View key={x.id} style={s.picture}>
            <RunPicture path={path} shot={x} />
            <Text variant="caption" tone="muted">{x.title + side(x.id)}</Text>
          </View>
        ))}
      </View>
    </ListSection>
  )
}

/** Files given with an answer or as proof: a picture shows, anything else is named. */
export function Attached({ files, path }: { files: readonly Attachment[] | undefined; path: string }) {
  const s = useStyles()
  if (!files?.length) return null
  return (
    <View style={s.pictures}>
      {files.map(f => (f.kind === 'image'
        ? <View key={f.id} style={s.picture}><RunPicture path={path} shot={{ id: f.id, phase: '', group: '', title: redactCredentials(f.name), file: f }} /></View>
        : <Text key={f.id} variant="code" tone="muted" selectable style={s.file}>{redactCredentials(f.name)}</Text>))}
    </View>
  )
}

/** Paths a task reads or plans to change: the name first, its folder under it, so a long one stays readable. */
export function Paths({ title, paths }: { title: string; paths: readonly string[] | undefined }) {
  if (!paths?.length) return null
  return (
    <ListSection title={title} aside={<Count>{paths.length}</Count>}>
      {paths.map((p) => {
        const clean = redactCredentials(p)
        const name = baseName(clean) || clean
        return <ListRow key={p} title={name} titleLines={0} mono subtitle={clean.slice(0, -name.length).replace(/[\\/]$/, '') || undefined} subtitleMono subtitleLines={0} />
      })}
    </ListSection>
  )
}

/** Past this a value stands under its name, not cut off beside it. */
const SHORT = 22
export function Numbers({ title, numbers, note }: { title: string; numbers: readonly (readonly [string, string])[]; note?: string }) {
  const shown = numbers.filter(n => n[1])
  if (!shown.length) return null
  return (
    <ListSection title={title} footer={note}>
      {shown.map(([label, value]) => (value.length > SHORT
        ? <ListRow key={label} title={label} subtitle={value} subtitleMono subtitleLines={0} />
        : <ListRow key={label} title={label} detail={value} />))}
    </ListSection>
  )
}

const useStyles = makeStyles(() => ({
  head: { flexDirection: 'row', gap: edge.text - edge.start - icon.size },
  dot: { width: icon.size, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0, gap: space[1] },
  inset: { paddingHorizontal: edge.start, paddingBottom: space[2] },
  pictures: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  picture: { flexBasis: '45%', flexGrow: 1, gap: space[1] },
  file: { flexBasis: '100%' },
}))
