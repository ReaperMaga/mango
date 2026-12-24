import { useMemo, useState } from 'react'
import { Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native'
import type { DiffLine } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Spinner, Text, edge, height, line } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'

/**
 * A unified diff, as the desktop draws it (`git/GitDiff.vue` in the Changes view, the diff inside
 * `ChatTool.vue` in a chat): line numbers, a sign column in the diff inks, added and removed lines on
 * the diff washes, hunk headers in quiet ink. Lines never wrap; the block
 * scrolls sideways. Used by a tool row (`lines`) and by the Changes screen (`text` from git).
 */
export interface ChatDiffProps {
  /** A tool call's diff, already split (`Part.diff`). */
  lines?: DiffLine[]
  /** A file's unified diff as git prints it. `null` while it loads. */
  text?: string | null
  error?: string | null
  /** Take the whole screen (the Changes screen): no frame, scrolls both ways. Otherwise an inline block in the flow. */
  fill?: boolean
  style?: StyleProp<ViewStyle>
}

type Kind = 'hunk' | 'add' | 'del' | 'ctx' | 'meta'
interface Row { kind: Kind; text: string; n: number | null }

/** Rows drawn before the reader asks for the rest: long diffs stay quick to open. */
const PAGE = 400

/** Port of GitDiff.vue's parser (unified diffs only; the phone has no side-by-side view). */
function parseGit(source: string) {
  const rows: Row[] = []
  let binary = false
  let truncated = false
  let renamedFrom: string | null = null
  let created = false
  let inHunk = false
  let columns = 1
  let oldN = 0
  let newN = 0
  const raw = source.split('\n')
  if (raw[raw.length - 1] === '') raw.pop()
  for (const line of raw) {
    if (line.startsWith('\\ Diff truncated')) { truncated = true; continue }
    if (line.startsWith('@@')) {
      const m = line.match(/^(@{2,}) (.+?) @{2,}/)
      columns = m ? m[1]!.length - 1 : 1
      const ranges = m ? m[2]!.split(' ') : []
      oldN = Number.parseInt(ranges[0]?.slice(1) ?? '', 10) || 0
      newN = Number.parseInt(ranges[ranges.length - 1]?.slice(1) ?? '', 10) || 0
      inHunk = true
      rows.push({ kind: 'hunk', text: line, n: null })
      continue
    }
    if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) { inHunk = false; continue }
    if (!inHunk) {
      if (/^Binary files .* differ$/.test(line) || line === 'GIT binary patch') binary = true
      else if (line.startsWith('rename from ')) renamedFrom = line.slice('rename from '.length)
      else if (line.startsWith('new file mode ')) created = true
      continue
    }
    if (line.startsWith('\\')) { rows.push({ kind: 'meta', text: line.replace(/^\\ ?/, ''), n: null }); continue }
    const marks = line.slice(0, columns)
    const kind: Kind = marks.includes('+') ? 'add' : marks.includes('-') ? 'del' : 'ctx'
    let n: number | null = null
    if (columns === 1) {
      n = kind === 'del' ? oldN : newN
      if (kind !== 'add') oldN++
      if (kind !== 'del') newN++
    }
    rows.push({ kind, text: line.slice(columns), n })
  }
  return { rows, binary, truncated, renamedFrom, created }
}

/** A tool's lines carry no numbers; when its hunk headers have ranges, count from them. */
function numberLines(lines: DiffLine[]): Row[] {
  let oldN = 0
  let newN = 0
  let known = false
  return lines.map((l) => {
    if (l.kind === 'hunk') {
      const m = l.text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      known = !!m
      if (m) { oldN = Number(m[1]); newN = Number(m[2]) }
      return { kind: 'hunk', text: l.text, n: null }
    }
    if (!known) return { kind: l.kind, text: l.text, n: null }
    const n = l.kind === 'del' ? oldN : newN
    if (l.kind !== 'add') oldN++
    if (l.kind !== 'del') newN++
    return { kind: l.kind, text: l.text, n }
  })
}

const SIGN: Record<Kind, string> = { add: '+', del: '−', ctx: ' ', hunk: '', meta: '' }
/** A monospace advance is about 0.6em (JetBrains Mono's, and close for the others). */
const ADVANCE = 0.6

export function ChatDiff({ lines, text, error, fill = false, style }: ChatDiffProps) {
  const s = useStyles()
  const t = useTheme()
  const tr = useT()
  const CH = t.type.mono.fontSize * ADVANCE * useTextGrowth()
  const [shown, setShown] = useState(PAGE)

  const parsed = useMemo(() => {
    if (lines) return { rows: numberLines(lines), binary: false, truncated: false, renamedFrom: null, created: false }
    return parseGit(text ?? '')
  }, [lines, text])

  const widest = parsed.rows.reduce((w, r) => (r.n !== null && r.n > w ? r.n : w), 0)
  const numbered = widest > 0
  const numWidth = Math.max(2, String(widest).length) * CH + space[3]
  const visible = parsed.rows.slice(0, shown)
  const rest = parsed.rows.length - visible.length

  const notes: { text: string; error?: boolean }[] = []
  if (error) notes.push({ text: error, error: true })
  else if (text === null && !lines) notes.push({ text: '' })
  else {
    if (parsed.renamedFrom) notes.push({ text: tr('git.renamedFrom', { path: parsed.renamedFrom }) })
    if (parsed.binary) notes.push({ text: tr('git.diff.binary') })
    else if (!parsed.rows.length) notes.push({ text: tr(parsed.created ? 'git.diff.emptyFile' : parsed.renamedFrom ? 'git.diff.moved' : 'git.diff.nothing') })
    if (parsed.truncated) notes.push({ text: tr('git.diff.truncated') })
  }

  const body = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.hscroll} bounces={false}>
      <View style={s.lines} accessibilityLabel={tr('chat.tool.diff')}>
        {visible.map((r, i) => (
          <View key={i} style={[s.line, s[r.kind], r.kind === 'hunk' && i > 0 && s.next]}>
            {r.kind !== 'hunk' && numbered ? <Text variant="mono" tone="subtle" style={[s.num, { width: numWidth }]}>{r.n ?? ''}</Text> : null}
            {r.kind !== 'hunk' ? <Text variant="mono" tone="subtle" style={[s.sign, s[`${r.kind}Ink`]]}>{SIGN[r.kind]}</Text> : null}
            <Text variant="mono" tone={r.kind === 'add' ? 'fg' : r.kind === 'hunk' || r.kind === 'meta' ? 'subtle' : 'muted'} selectable style={s.text}>{r.text || ' '}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  )

  return (
    <View style={[fill ? s.fill : s.box, style]}>
      {notes.map((n, i) => n.text
        ? <Text key={i} variant={n.error ? 'mono' : 'caption'} tone={n.error ? 'error' : 'subtle'} selectable style={[s.note, i > 0 && s.rule]}>{n.text}</Text>
        : <View key={i} style={s.loading}><Spinner size={14} label={tr('git.diff.reading')} /></View>)}
      {visible.length
        ? fill
          ? <ScrollView style={s.vscroll} contentContainerStyle={s.vpad}>{body}{rest > 0 ? <More rest={rest} step={PAGE * 5} onPress={() => setShown(v => v + PAGE * 5)} /> : null}</ScrollView>
          : <View style={[s.inline, notes.length ? s.rule : null]}>{body}{rest > 0 ? <More rest={rest} step={PAGE} onPress={() => setShown(v => v + PAGE)} /> : null}</View>
        : null}
    </View>
  )
}

function More({ rest, step, onPress }: { rest: number; step: number; onPress: () => void }) {
  const s = useStyles()
  const tr = useT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.more, pressed && s.morePressed]}>
      <Text variant="caption" tone="muted" tabular>{tr('git.diff.more', undefined, Math.min(rest, step))}</Text>
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  box: {
    borderWidth: line.box,
    borderColor: t.colors.lineSoft,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    backgroundColor: t.colors.bgInset,
    overflow: 'hidden',
  },
  fill: { flex: 1, backgroundColor: t.colors.bgInset },
  vscroll: { flex: 1 },
  vpad: { paddingBottom: space[8] },
  inline: {},
  hscroll: { flexGrow: 1 },
  lines: { flexGrow: 1, paddingVertical: space[2] },
  line: { flexDirection: 'row', paddingRight: space[3] },
  num: { textAlign: 'right', paddingRight: 2 },
  sign: { width: 18, textAlign: 'center' },
  // Ligatures off, as the desktop's diff: `::` and `->` stay the characters they are.
  text: { fontVariant: ['no-common-ligatures', 'no-contextual'] },
  ctx: {},
  add: { backgroundColor: t.colors.diffAddBg },
  del: { backgroundColor: t.colors.diffDelBg },
  hunk: { paddingLeft: edge.fill },
  next: { marginTop: space[2] },
  meta: {},
  ctxInk: {},
  addInk: { color: t.colors.diffAddFg },
  delInk: { color: t.colors.diffDelFg },
  hunkInk: {},
  metaInk: {},
  note: { paddingHorizontal: edge.fill, paddingVertical: space[2] },
  rule: { borderTopWidth: line.hair, borderTopColor: t.colors.line },
  loading: { padding: space[3], alignItems: 'flex-start' },
  more: { minHeight: height.row, alignItems: 'center', justifyContent: 'center', borderTopWidth: line.hair, borderTopColor: t.colors.line },
  morePressed: { backgroundColor: t.colors.bgHover },
}))
