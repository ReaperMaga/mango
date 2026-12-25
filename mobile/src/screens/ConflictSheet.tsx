import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { baseName } from '~/utils/paths'
import { chatTitle } from '@/chat/texts'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { takeSide, type StoppedOperation } from '@/remote/gitBatch'
import { changed } from '@/remote/gitBatch/operation'
import { problemText } from '@/run/problem'
import { sides, unready, type Unready } from '@/screens/branches/merging'
import { chatForConflicts, solveConflicts } from '@/screens/branches/solve'
import { needFree } from '@/screens/branches/work'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf } from '@/screens/names'
import { useThreads } from '@/state/threads'
import { makeStyles, space } from '@/theme'
import { Banner, haptic, icon, ListRow, ListSection, Sheet, Spinner, Text } from '@/ui'

/** Runs a step that changes the folder. A screen with actions of its own passes one that keeps them in order. */
export type RunStep = <T>(work: () => Promise<T>) => Promise<T>
const atOnce: RunStep = work => work()

export interface ConflictSheetOptions {
  path: string
  /** What waits half way; null for conflicts without one (a stash that was brought back). */
  operation: StoppedOperation | null
  /** The files in conflict now. */
  files: readonly string[]
  runStep?: RunStep
  /** A step is over, done or failed: read again, where `runStep` does not. */
  onChanged?: () => Promise<unknown>
}

export interface ConflictSheet {
  sheet: ReactNode
  /** Show what can be done with a file in conflict. */
  show: (file: string) => void
  /** Mark it resolved from its row. The sheet comes up only when something is left to decide. */
  resolve: (file: string) => void
}

/**
 * One file in conflict (the desktop's menu of a conflicted row, and the marker check of its merge editor): its diff, the
 * agent, one side whole, resolved. Used by the bar over a stopped merge and by Changes, which lists these files itself.
 */
export function useConflictSheet({ path, operation, files, runStep = atOnce, onChanged }: ConflictSheetOptions): ConflictSheet {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  /** Kept while the sheet slides away. */
  const [asked, setAsked] = useState<{ file: string; unready: Unready } | null>(null)
  const [open, setOpen] = useState(false)
  const [doing, setDoing] = useState<'ours' | 'theirs' | 'resolve' | 'solve' | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The side taken for a file, until the file is resolved. */
  const [taken, setTaken] = useState<Record<string, 'ours' | 'theirs'>>({})
  const running = useRef(false)
  const chat = useThreads(st => chatForConflicts(st, path))

  // The next commit of a rebase, or another merge: its conflicts are new ones, also in the same files.
  const which = operation && [operation.kind, operation.incoming, operation.commit, operation.step].join(' ')
  useEffect(() => { setTaken({}) }, [which])
  // It goes with its conflict: a side that deleted the file settles it at once.
  const settled = !!asked && !files.includes(asked.file)
  useEffect(() => { if (settled && !doing) setOpen(false) }, [settled, doing])

  const ask = (file: string, why: Unready = null) => { setAsked({ file, unready: why }); setOpen(true) }

  /** Run one step: never while a chat works in the folder. A failure is said in the sheet, also when a row's box began it. */
  const run = async (id: NonNullable<typeof doing>, file: string, work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setDoing(id)
    setError(null)
    try {
      needFree(path, tr)
      await work()
      haptic('success')
    } catch (e) {
      haptic('warning')
      setError(problemText(messageOf(e).trim(), tr))
      ask(file)
    }
    // What was read last stays.
    await onChanged?.().catch(() => {})
    running.current = false
    setDoing(null)
  }

  const show = (file: string) => {
    if (running.current) return
    setError(null)
    ask(file)
  }

  const take = (file: string, side: 'ours' | 'theirs') => void run(side, file, async () => {
    await runStep(() => takeSide(backend, path, file, side))
    setTaken(t => ({ ...t, [file]: side }))
  })

  /** Stage the file as it is. With markers left, or no side picked for a whole file, it asks first. */
  const resolve = (file: string, anyway: boolean) => void run('resolve', file, () => runStep(async () => {
    const name = file.startsWith('-') ? `./${file}` : file
    if (!anyway) {
      const [diff, [stages]] = await Promise.all([
        backend.gitDiff(path, file),
        backend.gitBatch(path, [{ args: ['ls-files', '-u', '-z', '--', name] }]),
      ])
      const why = unready(diff, stages!.out, !!taken[file])
      if (why) return ask(file, why)
    }
    await changed(backend, path, 'add', '-A', '--', name)
    setTaken(({ [file]: _, ...rest }) => rest)
  }))

  const solve = async (file: string) => {
    if (running.current) return
    running.current = true
    setDoing('solve')
    setError(null)
    try {
      const id = await solveConflicts(backend, path, operation, files, tr, [file])
      setOpen(false)
      router.push({ pathname: '/chat/[id]', params: { id } })
    } catch (e) {
      haptic('warning')
      setError(problemText(messageOf(e).trim(), tr))
    } finally {
      running.current = false
      setDoing(null)
    }
  }

  const names = sides(operation?.kind ?? 'merge')
  const spin = (id: typeof doing) => (doing === id ? <Spinner size={icon.size} /> : undefined)
  const body = (file: string, why: Unready) => (why
    ? (
        <ConfirmBox
          title={tr(why === 'noSide' ? 'git.merge.markResolved' : 'git.merge.markersLeftLabel')}
          message={why === 'noSide' ? tr('git.merge.noSideYet') : tr('git.merge.markersLeft', undefined, why.markers)}
          keepLabel={tr('git.merge.keepResolving')}
          actionLabel={tr('git.merge.markAnyway')}
          busy={doing === 'resolve'}
          onKeep={() => setAsked({ file, unready: null })}
          onConfirm={() => resolve(file, true)}
        />
      )
    : (
        <>
          <ListSection line>
            <ListRow
              title={tr('git.panel.openDiff')}
              onPress={() => {
                setOpen(false)
                router.push({ pathname: '/diff', params: { path, file } })
              }}
            />
            <ListRow
              title={tr('git.merge.solveFile')}
              subtitle={chat ? tr('git.merge.solveIn', { chat: chatTitle(chat.title) }) : tr('git.merge.solveNew')}
              subtitleLines={2}
              accessory="none"
              trailing={spin('solve')}
              disabled={settled}
              onPress={() => void solve(file)}
            />
          </ListSection>
          <ListSection line footer={taken[file] && !settled ? tr('m.git.sideTaken') : undefined}>
            {(['ours', 'theirs'] as const).map(side => (
              <ListRow
                key={side}
                title={tr(names[side])}
                subtitle={tr('git.merge.useTitle')}
                subtitleLines={2}
                accessory={taken[file] === side ? 'check' : 'none'}
                trailing={spin(side)}
                disabled={settled}
                onPress={() => take(file, side)}
              />
            ))}
          </ListSection>
          <ListSection line>
            <ListRow
              title={tr('git.merge.markResolved')}
              subtitle={tr('git.merge.markResolvedHint')}
              subtitleLines={2}
              accessory="none"
              trailing={spin('resolve')}
              disabled={settled}
              onPress={() => resolve(file, false)}
            />
          </ListSection>
        </>
      ))

  return {
    show,
    resolve: file => resolve(file, false),
    sheet: (
      <Sheet visible={open} onClose={() => setOpen(false)} title={asked ? baseName(asked.file) : ''}>
        {asked
          ? (
              <View style={s.sheet}>
                <Text variant="mono" tone="subtle" selectable>{asked.file}</Text>
                {error ? <Banner tone="error" message={error} /> : null}
                {body(asked.file, asked.unready)}
              </View>
            )
          : null}
      </Sheet>
    ),
  }
}

const useStyles = makeStyles(() => ({ sheet: { gap: space[3] } }))
