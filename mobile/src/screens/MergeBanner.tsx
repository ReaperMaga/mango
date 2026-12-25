import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { onFilesChanged } from '@/agents/run'
import { chatTitle } from '@/chat/texts'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { abortOperation, ConflictsError, continueOperation, skipOperation, type StoppedOperation } from '@/remote/gitBatch'
import { STATUS, statusIn, saidBy } from '@/remote/gitBatch/operation'
import { problemText } from '@/run/problem'
import { abortWords, headline, parts, progress, question } from '@/screens/branches/merging'
import { chatForConflicts, solveConflicts } from '@/screens/branches/solve'
import { needFree } from '@/screens/branches/work'
import { useConflictSheet, type ConflictSheetOptions, type RunStep } from '@/screens/ConflictSheet'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf } from '@/screens/names'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, edge, haptic, line, ListRow, ListSection, Sheet, Text } from '@/ui'

export interface MergeBannerProps {
  path: string
  /** Something here changed the folder or its history: read again. `said`: what git's answer comes to, in a sentence. */
  onChanged: (said?: string, failed?: boolean) => void
  /** Another value makes it look again: for a screen that changes files itself. It also looks on focus and after an agent's turn. */
  version?: number | string
  /** Hears what is in progress whenever it was read. */
  onRead?: (operation: StoppedOperation | null) => void
  /** The files in conflict, when the screen lists them itself; left out, they are read and listed here. */
  conflicts?: readonly string[]
  /** For a screen that keeps its own actions in order. */
  runStep?: RunStep
  /** Where the commit that finishes a merge is made, when that is not on the same screen. */
  onCommit?: () => void
}

type Stopped = { op: StoppedOperation; files: string[] }
type StepId = 'abort' | 'continue' | 'skip'

/**
 * A merge, rebase, cherry-pick or revert that waits half way (the desktop's `GitMergeBanner.vue`): what it is, how many
 * files are in conflict, and the ways on or back. Shows nothing while none is in progress.
 */
export function MergeBanner({ path, onChanged, version = 0, onRead, conflicts, runStep = work => work(), onCommit }: MergeBannerProps) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const [stopped, setStopped] = useState<Stopped | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [doing, setDoing] = useState<StepId | 'solve' | null>(null)
  const [asking, setAsking] = useState(false)
  const running = useRef(false)
  const chat = useThreads(st => chatForConflicts(st, path))
  const hear = useRef(onRead)
  hear.current = onRead
  const listed = !conflicts

  const reads = useRef(0)
  const read = useCallback(async (): Promise<Stopped | null> => {
    const mine = ++reads.current
    const [op, status] = await Promise.all([backend.gitOperation(path), listed ? backend.gitBatch(path, [STATUS]).then(([r]) => r!) : null])
    if (op && status && status.code !== 0) throw new Error(saidBy(status, 'git status'))
    const next = op ? { op, files: status ? statusIn(status).files.filter(f => f.conflicted).map(f => f.path) : [] } : null
    if (reads.current === mine) {
      setStopped(next)
      hear.current?.(op)
    }
    return next
  }, [path, listed])
  // The screen says why nothing can be read; what was read last stays.
  useFocusEffect(useCallback(() => { read().catch(() => {}) }, [read]))
  const seen = useRef(version)
  useEffect(() => {
    if (seen.current === version) return
    seen.current = version
    read().catch(() => {})
  }, [version, read])
  useEffect(() => onFilesChanged((p) => { if (p === path || p.startsWith(`${path}/`)) read().catch(() => {}) }), [path, read])

  const files = conflicts ?? stopped?.files ?? []
  if (!stopped) return null
  const { op } = stopped
  const left = files.length
  const reason = (e: unknown) => problemText(messageOf(e).trim(), tr)

  /** Run one step: never while a chat works in the folder. */
  const step = async (id: StepId) => {
    if (running.current) return
    running.current = true
    setDoing(id)
    setError(null)
    let said: string | undefined
    let failed: string | null = null
    try {
      needFree(path, tr)
      said = await runStep(() => ({ abort: abortOperation, continue: continueOperation, skip: skipOperation })[id](backend, path))
      setAsking(false)
      haptic('success')
    } catch (e) {
      haptic('warning')
      // It stopped at the next conflicts, which are listed anyway.
      failed = e instanceof ConflictsError ? e.message.split('\n')[0]! : reason(e)
      setError(failed)
    }
    let now: Stopped | null = stopped
    try { now = await read() } catch { /* what was read last stays */ }
    running.current = false
    setDoing(null)
    // Without a banner left, the screen says why the step came to nothing.
    if (!now && failed) onChanged(failed, true)
    else onChanged(said)
  }

  const solve = async () => {
    if (running.current) return
    running.current = true
    setDoing('solve')
    setError(null)
    try {
      const id = await solveConflicts(backend, path, op, files, tr)
      router.push({ pathname: '/chat/[id]', params: { id } })
    } catch (e) {
      setError(reason(e))
    } finally {
      running.current = false
      setDoing(null)
    }
  }

  const meta = progress(op, tr)
  const abort = abortWords(op.kind)
  const failed = error ? <Banner tone="error" message={error} /> : null

  return (
    <View style={s.banner} accessibilityLabel={tr('git.merge.region')}>
      <View accessible accessibilityRole="header" accessibilityLiveRegion="polite">
        <Text variant="label">
          {parts(tr, headline(op)).map((p, i) => (p.value ? <Text key={i} variant="code">{p.text}</Text> : p.text))}
        </Text>
        <Text variant="caption" tone="subtle">
          <Text variant="caption" tone={left ? 'waiting' : 'done'}>{left ? tr('git.merge.conflicts', undefined, left) : tr('git.merge.resolved')}</Text>
          {meta ? ` · ${meta}` : ''}
        </Text>
        {left || (op.kind === 'merge' && onCommit)
          ? null
          : <Text variant="caption" tone="subtle">{tr(op.kind === 'merge' ? 'git.merge.commitBelow' : 'git.merge.continueNow')}</Text>}
      </View>

      {left && listed
        ? <ConflictList path={path} operation={op} files={files} runStep={runStep} onChanged={async () => { await read(); onChanged() }} />
        : null}

      {asking ? null : failed}

      <View style={s.ways}>
        <ButtonRow>
          {left
            ? <Button label={tr('git.merge.solve')} loading={doing === 'solve'} disabled={!!doing} onPress={() => void solve()} />
            : op.kind !== 'merge'
              ? <Button label={tr('git.merge.continue')} variant="primary" loading={doing === 'continue'} disabled={!!doing} onPress={() => void step('continue')} />
              : onCommit ? <Button label={tr('git.branches.commit')} variant="primary" disabled={!!doing} onPress={onCommit} /> : null}
          {op.kind === 'rebase'
            ? (
                <Button
                  label={tr('git.merge.skip')}
                  loading={doing === 'skip'}
                  disabled={!!doing}
                  accessibilityHint={op.commit ? tr('git.merge.skipTitle', { commit: op.commit }) : undefined}
                  onPress={() => void step('skip')}
                />
              )
            : null}
          <Button label={`${tr(abort.act)}…`} variant="danger" disabled={!!doing} onPress={() => { setError(null); setAsking(true) }} />
        </ButtonRow>
        {left
          ? <Text variant="caption" tone="subtle">{chat ? tr('git.merge.solveTitle', { chat: chatTitle(chat.title) }) : tr('git.merge.solveNewTitle')}</Text>
          : null}
      </View>

      <Sheet visible={asking} onClose={() => setAsking(false)} title={tr(abort.act)}>
        <View style={s.sheet}>
          {failed}
          <ConfirmBox
            {...question(tr(abort.ask))}
            keepLabel={tr('git.merge.keepGoing')}
            actionLabel={tr(abort.act)}
            busy={doing === 'abort'}
            onKeep={() => setAsking(false)}
            onConfirm={() => void step('abort')}
          />
        </View>
      </Sheet>
    </View>
  )
}

/** The files in conflict, for a screen that lists no files itself. */
function ConflictList({ files, ...options }: ConflictSheetOptions) {
  const { show, sheet } = useConflictSheet({ files, ...options })
  return (
    <>
      <ListSection line={false}>
        {files.map(f => <ListRow key={f} title={f} mono onPress={() => show(f)} accessory="none" />)}
      </ListSection>
      {sheet}
    </>
  )
}

const useStyles = makeStyles(t => ({
  banner: { gap: space[2], marginHorizontal: -edge.start, paddingHorizontal: edge.start, paddingBottom: space[4], borderBottomWidth: line.hair, borderBottomColor: t.colors.line },
  ways: { gap: space[2] },
  sheet: { gap: space[3] },
}))
