import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, Linking, ScrollView, Text as Inline, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Check, Copy } from 'lucide-react-native'
import { lexer, type Token, type Tokens } from 'marked'
import { useT } from '@/i18n'
import { makeStyles, space, useReducedMotion, useTheme } from '@/theme'
import { IconButton, Text, edge, haptic, height, icon, line } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { replyImagePath } from '~/utils/imagePaths'
import { ChatPicture } from './ChatPicture'

/**
 * Agent markdown, drawn natively by walking `marked`'s tokens (the desktop renders the same
 * tokens to HTML in `ChatMarkdown.vue`). Agent output is untrusted text, so:
 * - raw HTML is shown as the literal text it is, never interpreted;
 * - links open only when they are http(s), in the system browser; anything else stays text;
 * - pictures (`![alt](path)`) are shown only from files inside the chat's environment (a
 *   screenshot the agent took there), read through `backend.chatImage`, which accepts nothing but
 *   real raster images. Web addresses are never fetched (a picture URL can carry data out of the
 *   chat): those, and every picture when there is no `base`, show their alt text only.
 */
export interface ChatMarkdownProps {
  text: string
  /** Still being written: a caret in the accent blinks at the end. */
  streaming?: boolean
  /** The chat's folder in its environment (`env://…`): pictures are read there. None: alt text only. */
  base?: string | null
  /** It stands in a box: code keeps to its column instead of standing out to the box's edge. */
  boxed?: boolean
}

const SAFE_LINK = /^https?:\/\//i

/** Text tokens keep character references as written; show them as the characters they stand for. */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
function decode(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

export function ChatMarkdown({ text, streaming = false, base = null, boxed = false }: ChatMarkdownProps) {
  const s = useStyles()
  const grow = useTextGrowth()
  const cell = useTheme().type.bodySm.fontSize * grow
  const picture = useT()('chat.tool.summary.image')
  const tokens = useMemo(() => {
    try {
      return lexer(text, { gfm: true, breaks: false })
    } catch {
      return null
    }
  }, [text])
  if (!tokens) return <Text variant="chat" selectable>{text}</Text>
  const blocks = tokens.filter(t => t.type !== 'space' && t.type !== 'def')
  return <View style={s.root}>{renderBlocks(blocks, { s, base, grow, cell, picture, depth: boxed ? 1 : 0, tone: 'fg' }, streaming)}</View>
}

type S = ReturnType<typeof useStyles>
/** What every block needs. */
interface Ctx {
  s: S
  /** Where pictures are read. */
  base: string | null
  /** How much the phone's text size makes text grow. */
  grow: number
  /** The size of a table cell's text, as shown. */
  cell: number
  /** What a picture without a name is called. */
  picture: string
  /** Inside a list or a quote: code keeps to its column instead of standing out to the box edge. */
  depth: number
  tone: 'fg' | 'muted'
}

/** A picture the environment can show: a local path in a chat that has one. */
function pictureOf(tk: Token, { base, picture }: Ctx): { path: string; name: string } | null {
  if (tk.type !== 'image' || !base) return null
  const t = tk as Tokens.Image
  const path = replyImagePath(t.href, base)
  if (!path) return null
  return { path, name: t.text.trim() || path.split('/').filter(Boolean).pop() || picture }
}

type Run = { kind: 'text'; tokens: Token[] } | { kind: 'picture'; path: string; name: string }

/** A paragraph's inline tokens, split around its pictures (a picture cannot sit inside a line of text here). */
function runsOf(tokens: Token[], c: Ctx): Run[] {
  const runs: Run[] = []
  for (const tk of tokens) {
    const pic = pictureOf(tk, c)
    if (pic) { runs.push({ kind: 'picture', ...pic }); continue }
    const last = runs[runs.length - 1]
    if (last?.kind === 'text') last.tokens.push(tk)
    else runs.push({ kind: 'text', tokens: [tk] })
  }
  // The line breaks and spaces between pictures are not text of their own.
  return runs.filter(r => r.kind === 'picture' || r.tokens.some(t => t.raw.trim() !== ''))
}

/** Blocks in order; the caret goes at the end of the last one that is text, else on its own after. */
function renderBlocks(tokens: Token[], c: Ctx, caret: boolean): ReactNode[] {
  const out: ReactNode[] = []
  tokens.forEach((tk, i) => {
    const last = i === tokens.length - 1
    out.push(block(tk, `b${i}`, c, caret && last, i === 0))
  })
  if (caret && !tokens.length) out.push(<Caret key="caret" />)
  return out
}

function block(tk: Token, key: string, c: Ctx, caret: boolean, first: boolean): ReactNode {
  const { s, tone } = c
  switch (tk.type) {
    case 'paragraph':
    case 'text': {
      const t = tk as Tokens.Paragraph | Tokens.Text
      const runs = t.tokens && c.base ? runsOf(t.tokens, c) : null
      if (runs?.some(r => r.kind === 'picture')) {
        const end = runs[runs.length - 1]!
        return (
          <View key={key} style={s.inner}>
            {runs.map((r, i) => r.kind === 'picture'
              ? <ChatPicture key={i} base={c.base!} path={r.path} name={r.name} />
              : (
                  <Text key={i} variant="chat" tone={tone} selectable>
                    {inline(r.tokens, c, `${key}-${i}`)}
                    {caret && r === end ? <CaretText /> : null}
                  </Text>
                ))}
            {caret && end.kind === 'picture' ? <Caret /> : null}
          </View>
        )
      }
      return (
        <Text key={key} variant="chat" tone={tone} selectable>
          {t.tokens ? inline(t.tokens, c, key) : decode(t.text)}
          {caret ? <CaretText /> : null}
        </Text>
      )
    }
    case 'heading': {
      const t = tk as Tokens.Heading
      return (
        <Text key={key} variant="chat" selectable accessibilityRole="header" style={[s.strong, !first && s.heading]}>
          {inline(t.tokens, c, key)}
          {caret ? <CaretText /> : null}
        </Text>
      )
    }
    case 'code': {
      const text = (tk as Tokens.Code).text.replace(/\n$/, '')
      return (
        <View key={key} style={[s.pre, !c.depth && s.preOut]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false} contentContainerStyle={s.preText}>
            <Text variant="code" selectable style={s.code}>{text}</Text>
          </ScrollView>
          {caret ? <Caret inBox /> : <CopyCode text={text} grow={c.grow} />}
        </View>
      )
    }
    case 'blockquote': {
      const t = tk as Tokens.Blockquote
      return (
        <View key={key} style={s.quote}>
          {renderBlocks(t.tokens.filter(x => x.type !== 'space'), { ...c, depth: c.depth + 1, tone: 'muted' }, caret)}
        </View>
      )
    }
    case 'list': {
      const t = tk as Tokens.List
      const start = typeof t.start === 'number' ? t.start : 1
      // The number or the dot on the text edge, the words 24 in; a long list's numbers need a little more.
      const column = (t.ordered && start + t.items.length > 10 ? 32 : 24) * c.grow
      return (
        <View key={key} style={s.list}>
          {t.items.map((item, i) => {
            const body = item.tokens.filter(x => x.type !== 'checkbox' && x.type !== 'space')
            return (
              <View key={i} style={s.item}>
                <View style={{ minWidth: column }}>
                  {item.task
                    ? <TaskBox checked={!!item.checked} grow={c.grow} />
                    : <Text variant="chat" tone="subtle" tabular>{t.ordered ? `${start + i}.` : '•'}</Text>}
                </View>
                <View style={s.itemBody}>{renderBlocks(body, { ...c, depth: c.depth + 1 }, caret && i === t.items.length - 1)}</View>
              </View>
            )
          })}
        </View>
      )
    }
    case 'table': {
      const t = tk as Tokens.Table
      // Each column as wide as its longest cell needs, within limits; long cells wrap inside it.
      const widths = t.header.map((h, at) => {
        const longest = Math.max(h.text.length, ...t.rows.map(r => r[at]?.text.length ?? 0))
        return Math.min(17, Math.max(4, longest * 0.6 + 0.6)) * c.cell
      })
      const row = (cells: Tokens.TableCell[], head: boolean, r: number) => (
        <View key={r} style={s.tr}>
          {cells.map((cell, at) => (
            <Text
              key={at}
              selectable
              variant={head ? 'label' : 'bodySm'}
              tone={head ? 'muted' : tone}
              tabular
              style={{ width: widths[at], textAlign: cell.align ?? 'left' }}
            >
              {inline(cell.tokens, c, `${key}-${r}-${at}`)}
            </Text>
          ))}
        </View>
      )
      return (
        <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} bounces={false} style={[s.table, !c.depth && s.tableOut]} contentContainerStyle={!c.depth && s.tableText}>
          <View>
            {row(t.header, true, -1)}
            {t.rows.map((r, i) => row(r, false, i))}
          </View>
        </ScrollView>
      )
    }
    case 'hr':
      return <View key={key} style={s.hr} />
    case 'html':
      // Shown as written. Never interpreted.
      return (
        <Text key={key} variant="chat" tone={tone} selectable>
          {(tk as Tokens.HTML).text.replace(/\n+$/, '')}
          {caret ? <CaretText /> : null}
        </Text>
      )
    default:
      return (
        <Text key={key} variant="chat" tone={tone} selectable>
          {'tokens' in tk && Array.isArray(tk.tokens) ? inline(tk.tokens, c, key) : decode(tk.raw)}
        </Text>
      )
  }
}

function inline(tokens: Token[], c: Ctx, prefix: string): ReactNode[] {
  const { s } = c
  return tokens.map((tk, i) => {
    const key = `${prefix}.${i}`
    switch (tk.type) {
      case 'text': {
        const t = tk as Tokens.Text
        return t.tokens ? <Inline key={key}>{inline(t.tokens, c, key)}</Inline> : decode(t.text)
      }
      case 'escape':
        return (tk as Tokens.Escape).text
      case 'strong':
        return <Inline key={key} style={s.strong}>{inline((tk as Tokens.Strong).tokens, c, key)}</Inline>
      case 'em':
        return <Inline key={key} style={s.em}>{inline((tk as Tokens.Em).tokens, c, key)}</Inline>
      case 'del':
        return <Inline key={key} style={s.del}>{inline((tk as Tokens.Del).tokens, c, key)}</Inline>
      case 'codespan':
        return <Inline key={key} style={s.codespan}>{(tk as Tokens.Codespan).text}</Inline>
      case 'br':
        return '\n'
      case 'link': {
        const t = tk as Tokens.Link
        const label = inline(t.tokens, c, key)
        if (!SAFE_LINK.test(t.href)) return <Inline key={key}>{label}</Inline>
        return (
          <Inline
            key={key}
            style={s.link}
            accessibilityRole="link"
            accessibilityHint={t.href}
            onPress={() => { Linking.openURL(t.href).catch(() => {}) }}
          >
            {label}
          </Inline>
        )
      }
      case 'image': {
        // Alt text only: a web picture is never fetched, and a local one shows only on its own (runsOf).
        const alt = (tk as Tokens.Image).text.trim()
        return <Inline key={key} style={s.alt}>{alt || c.picture}</Inline>
      }
      case 'html':
        return (tk as Tokens.Tag).text
      case 'checkbox':
        return null
      default:
        return 'text' in tk && typeof tk.text === 'string' ? decode(tk.text) : tk.raw
    }
  })
}

/** A box in a list of tasks: empty, or with a check. */
function TaskBox({ checked, grow }: { checked: boolean; grow: number }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  return (
    <View style={[s.taskLine, { height: t.type.chat.lineHeight * grow }]}>
      <View style={s.box} accessible accessibilityLabel={tr(checked ? 'm.chat.taskDone' : 'm.chat.taskOpen')}>
        {checked ? <Check size={icon.small} strokeWidth={icon.stroke} color={t.colors.fg} /> : null}
      </View>
    </View>
  )
}

/** A code block's copy button, in its corner and outside what scrolls. */
function CopyCode({ text, grow }: { text: string; grow: number }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const id = setTimeout(() => setDone(false), 1600)
    return () => clearTimeout(id)
  }, [done])
  return (
    <View style={s.copy}>
      {/* Hides the code that scrolls under the icon: the first line, not the start of the second. */}
      <View style={[s.copyGround, { height: CODE_PAD + t.type.code.lineHeight * grow }]} />
      <IconButton
        icon={done ? Check : Copy}
        label={tr(done ? 'common.actions.copied' : 'chat.markdown.copyCode')}
        onPress={() => { void Clipboard.setStringAsync(text).then(() => { haptic('success'); setDone(true) }) }}
      />
    </View>
  )
}

/** The streaming caret at the end of a line of text: a block in the accent, blinking. */
function CaretText() {
  const s = useStyles()
  const blink = useBlink()
  return <Animated.Text style={[s.caretText, { opacity: blink }]}>{'  '}</Animated.Text>
}

/** The caret on its own line, after a picture, or at the foot of a block of code. */
function Caret({ inBox = false }: { inBox?: boolean }) {
  const s = useStyles()
  const blink = useBlink()
  return <Animated.View style={[s.caretBlock, inBox && s.caretIn, { opacity: blink }]} />
}

function useBlink() {
  const reduced = useReducedMotion()
  const v = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (reduced) return
    // steps(2) over 1s: on for half, off for half.
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(500),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(v, { toValue: 1, duration: 0, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [reduced, v])
  return v
}

/** Above and below the code in its box: one line and its copy button are both 44 high. */
const CODE_PAD = space[3] - line.box
const useStyles = makeStyles(t => ({
  root: { gap: space[3] },
  inner: { gap: space[3] },
  strong: { ...t.fonts.strong },
  heading: { marginTop: space[2] },
  em: { ...t.fonts.italic },
  del: { textDecorationLine: 'line-through', color: t.colors.fgMuted },
  codespan: { ...t.fonts.mono, fontSize: t.type.code.fontSize, backgroundColor: t.colors.bgCode },
  link: { color: t.colors.accentInk, textDecorationLine: 'underline' },
  alt: { color: t.colors.fgSubtle },
  pre: {
    backgroundColor: t.colors.bgInset,
    borderWidth: line.box,
    borderColor: t.colors.lineSoft,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  // From 8 to 8, its text in line with the words around it.
  preOut: { marginHorizontal: -edge.fill },
  preText: { paddingVertical: CODE_PAD, paddingLeft: edge.fill - line.box, paddingRight: height.row },
  code: { fontVariant: ['no-common-ligatures', 'no-contextual'] },
  copy: { position: 'absolute', top: 0, right: 0 },
  copyGround: { position: 'absolute', top: 0, right: 0, left: 0, backgroundColor: t.colors.bgInset },
  quote: { gap: space[3], paddingLeft: space[6] },
  list: { gap: space[2] },
  item: { flexDirection: 'row', alignItems: 'flex-start' },
  itemBody: { flex: 1, minWidth: 0, gap: space[2] },
  taskLine: { justifyContent: 'center' },
  box: {
    width: icon.size,
    height: icon.size,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.xs,
    borderWidth: line.box,
    borderColor: t.colors.lineStrong,
  },
  table: { flexGrow: 0 },
  // It scrolls out to the edge of the boxes.
  tableOut: { marginHorizontal: -edge.fill },
  tableText: { paddingHorizontal: edge.fill },
  tr: { flexDirection: 'row', gap: space[6], paddingVertical: space[2], borderBottomWidth: line.hair, borderBottomColor: t.colors.line },
  hr: { height: line.hair, backgroundColor: t.colors.line },
  caretText: { backgroundColor: t.colors.accent },
  caretBlock: { width: 7, height: 16, backgroundColor: t.colors.accent },
  caretIn: { marginLeft: edge.fill - line.box, marginBottom: space[3] },
}))
