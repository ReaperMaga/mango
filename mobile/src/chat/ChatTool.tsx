import { createContext, useContext, useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native'
import { useRouter } from 'expo-router'
import type { Attachment, Part } from '~/types/chat'
import { itemNumber } from '~/utils/forge'
import { createdBy } from '~/utils/githubLinks'
import { lineCounts, stripCd } from '~/utils/toolRows'
import { useLocale, useT } from '@/i18n'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Button, Text, edge, height, line } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { ChatDiff } from './ChatDiff'
import { savedScreenshot } from '~/utils/imagePaths'
import { parseEnvPath } from '~/utils/envPath'
import { usePicture } from './usePicture'
import { PictureViewer } from './ChatPicture'
import { toolLabel, toolSummary } from './texts'

export type ToolPart = Extract<Part, { type: 'tool' }>

/**
 * What the rows need from the chat they are in: the folders its agent works in (a command's `cd` into one is left out
 * of its row), and the chat itself, for the pull request or issue a call opened.
 */
export const ChatRows = createContext<{ folders: string[]; chatId: string | null }>({ folders: [], chatId: null })

/** Output lines shown before the rest is asked for: a chat stays scrollable past a long log. */
const OUTPUT_LINES = 12

export interface ChatToolProps {
  part: ToolPart
  /** A delegated task has a chat of its own (the sub-agent's): "Open" goes there. */
  onOpenChild?: (childId: string) => void
}

/** One thing the agent did (the desktop's `ChatTool.vue`): what, on what, and how it ended. The row opens its output or its diff. */
export function ChatTool({ part, onOpenChild }: ChatToolProps) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const { folders, chatId } = useContext(ChatRows)
  const links = useThreads(st => (chatId && st.threads[chatId] ? st.rootOf(chatId)?.links : undefined))
  /** The sub-agent's or called chat, unless it was deleted since. */
  const child = useThreads(st => (part.childId && st.threads[part.childId] ? part.childId : null))
  const expandable = !!(part.output || part.diff?.length)
  const failed = part.status === 'error'
  const [open, setOpen] = useState(failed)
  const [all, setAll] = useState(false)

  const command = part.tool === 'bash' ? stripCd(part.target, folders) : part.target
  const counts = lineCounts(part.summary)
  const end = counts
    ? `+${counts.add}${counts.del !== null ? ` −${counts.del}` : ''}`
    : part.summary ? toolSummary(part.summary) : failed ? tr('chat.tool.summary.failed') : ''
  // The row uses the preview. Only opening it reads the original from this environment.
  const pictures = (part.images ?? []).filter(a => a.thumb?.startsWith('data:image/'))
  const saved = pictures.length === 1 ? savedScreenshot(part.output) : undefined
  const lines = open && part.output && !part.diff?.length ? part.output.replace(/\n+$/, '').split('\n') : []
  // What the call opened, once the chat is linked to it.
  const made = createdBy(part).filter(it => links?.some(l => l.key === it.key))

  return (
    <View>
      <View style={s.row}>
        <StepRow
          verb={part.label ? toolLabel(part.label) : tr(`chat.tool.${part.status === 'running' ? 'doing' : 'done'}.${part.tool}`)}
          target={command || part.description || ''}
          // An 'other' tool's subject (a sub-agent's task, a plan's step) is prose; the rest is machine text.
          mono={part.tool !== 'other' && !!command}
          path={part.tool === 'read' || part.tool === 'edit' || part.tool === 'write'}
          end={end}
          failed={failed && !counts}
          hint={command ? part.description : undefined}
          open={open}
          onPress={expandable ? () => setOpen(o => !o) : undefined}
        />
        {made.map(it => (
          <Button
            key={it.key}
            variant="ghost"
            size="sm"
            edge="end"
            style={s.middle}
            label={itemNumber(it)}
            accessibilityHint={tr('m.chat.openItem', { number: itemNumber(it) })}
            onPress={() => router.push({ pathname: '/pull', params: { chat: useThreads.getState().rootOf(chatId!)?.id ?? chatId!, key: it.key } })}
          />
        ))}
        {child && onOpenChild
          ? <Button variant="ghost" size="sm" edge="end" style={s.middle} label={tr('common.actions.open')} accessibilityHint={tr('chat.tasks.openSub')} onPress={() => onOpenChild(child)} />
          : null}
      </View>

      {pictures.length
        ? <View style={s.pictures} accessibilityLabel={tr('chat.tool.images')}>{pictures.map(a => <ToolPicture key={a.id} picture={a} path={a.environmentImage ?? saved} />)}</View>
        : null}

      {open && part.diff?.length ? <ChatDiff lines={part.diff} style={s.detail} /> : null}
      {lines.length
        ? (
            <View style={[s.detail, s.out]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false} contentContainerStyle={s.outText}>
                <Text variant="mono" tone="muted" selectable style={s.plain}>{(all ? lines : lines.slice(0, OUTPUT_LINES)).join('\n')}</Text>
              </ScrollView>
              {lines.length > OUTPUT_LINES && !all
                ? (
                    <Pressable onPress={() => setAll(true)} accessibilityRole="button" style={({ pressed }) => [s.more, pressed && s.pressed]}>
                      <Text variant="caption" tone="muted" tabular>{tr('chat.pane.showAll', { n: lines.length })}</Text>
                    </Pressable>
                  )
                : null}
            </View>
          )
        : null}
    </View>
  )
}

/** The words of the first column need more room in German and Russian, as on the desktop. */
const VERB = { en: 60, de: 78, ru: 92 }

/** The one row of a step, also a thought's: what was done, on what, how it ended. No icon; color only for a failure's word. */
export function StepRow({ verb, target, mono, path, quiet, end, failed, hint, open, onPress }: {
  verb: string
  target: string
  mono?: boolean
  /** A path: cut in its middle, so the file's name stays. */
  path?: boolean
  /** The target only starts something longer. */
  quiet?: boolean
  end?: string
  failed?: boolean
  hint?: string
  open?: boolean
  /** Opens its detail; a row without any is only read. */
  onPress?: () => void
}) {
  const s = useStyles()
  const locale = useLocale()
  const grow = useTextGrowth()
  const label = [`${verb} ${target}`.trim(), end].filter(Boolean).join(', ')
  const content = (
    <>
      <Text variant="caption" tone="subtle" style={{ minWidth: VERB[locale] * grow }}>{verb}</Text>
      <Text variant={mono ? 'mono' : 'bodySm'} tone={quiet ? 'muted' : 'fg'} numberOfLines={1} ellipsizeMode={path ? 'middle' : 'tail'} style={s.target}>{target}</Text>
      {end ? <Text variant="caption" tone={failed ? 'error' : 'subtle'} tabular numberOfLines={1} style={s.end}>{end}</Text> : null}
    </>
  )
  return onPress
    ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={{ expanded: !!open }}
          style={({ pressed }) => [s.step, pressed && s.pressed]}
        >
          {content}
        </Pressable>
      )
    : <View accessible accessibilityLabel={label} accessibilityHint={hint} style={s.step}>{content}</View>
}

/** Tallest a tool's picture stands in the chat; tap it for the whole thing. */
const PICTURE_HEIGHT = 240

/**
 * A picture a tool produced (a screenshot, an image file the agent read), as its preview: as wide as
 * the column allows (never wider than the preview), capped in height, and full screen on tap.
 */
function ToolPicture({ picture, path }: { picture: Attachment; path?: string }) {
  const tr = useT()
  const s = useStyles()
  const uri = picture.thumb!
  const base = useContext(ChatRows).folders[0]
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [width, setWidth] = useState(0)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    Image.getSize(uri, (w, h) => { if (live && w && h) setNatural({ w, h }) }, () => {})
    return () => { live = false }
  }, [uri])

  let size: { width: number; height: number } | null = null
  if (natural && width) {
    let w = Math.min(width, natural.w)
    let h = (w * natural.h) / natural.w
    if (h > PICTURE_HEIGHT) { h = PICTURE_HEIGHT; w = (h * natural.w) / natural.h }
    size = { width: Math.round(w), height: Math.round(h) }
  }
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width - 2)}>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={tr('chat.view', { name: picture.name })}
        style={({ pressed }) => [s.frame, pressed && s.framePressed]}
      >
        <Image source={{ uri }} accessibilityIgnoresInvertColors resizeMode="contain" style={size ?? s.sizing} />
      </Pressable>
      {open && (base && parseEnvPath(base) && path
        ? <ToolOriginal base={base} path={path} preview={uri} name={picture.name} onClose={() => setOpen(false)} />
        : <PictureViewer uri={uri} name={picture.name} onClose={() => setOpen(false)} />)}
    </View>
  )
}

function ToolOriginal({ base, path, preview, name, onClose }: { base: string; path: string; preview: string; name: string; onClose: () => void }) {
  const picture = usePicture(base, path)
  return <PictureViewer uri={picture.status === 'ready' ? picture.uri : preview} name={name} onClose={onClose} />
}

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  step: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: height.row,
    marginHorizontal: -edge.fill,
    paddingHorizontal: edge.fill,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: t.colors.bgHover },
  middle: { alignSelf: 'center' },
  target: { flex: 1, minWidth: 0 },
  end: { flexShrink: 0, maxWidth: '45%' },
  // A box from 8 to 8, its text on the text edge.
  detail: { marginHorizontal: -edge.fill, marginBottom: space[2] },
  out: {
    borderWidth: line.box,
    borderColor: t.colors.lineSoft,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    backgroundColor: t.colors.bgInset,
    overflow: 'hidden',
  },
  outText: { paddingVertical: space[2], paddingHorizontal: edge.fill - line.box },
  plain: { fontVariant: ['no-common-ligatures', 'no-contextual'] },
  more: { minHeight: height.row, justifyContent: 'center', paddingHorizontal: edge.fill - line.box, borderTopWidth: line.hair, borderTopColor: t.colors.line },
  pictures: { marginBottom: space[2], gap: space[2] },
  frame: {
    alignSelf: 'flex-start',
    minWidth: height.row,
    minHeight: height.row,
    overflow: 'hidden',
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  framePressed: { borderColor: t.colors.lineStrong, opacity: 0.9 },
  // Before the preview has told its size: a common screenshot shape.
  sizing: { width: 240, height: 135 },
}))
