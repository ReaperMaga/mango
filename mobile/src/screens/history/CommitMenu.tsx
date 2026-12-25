import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import { Cloud, Copy, FileText, GitBranch, GitBranchPlus, GitCommitHorizontal } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, edge, haptic, icon, ListRow, ListSection, Sheet, TextField } from '@/ui'
import { backend } from '@/remote'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf, projectName } from '@/screens/names'
import { branchAt, goToBranch, goToCommit } from './actions'
import { checkoutsOf, typedName, type BranchTarget, type MarkedCommit, type Place } from './menu'

/** What the sheet shows: a commit's actions, a question, or the name of a new branch. */
type Step =
  | { kind: 'menu' }
  | { kind: 'commit' }
  | { kind: 'branch'; target: BranchTarget }
  /** `checkout`: it is switched to as well, as the desktop does from a commit without a branch. */
  | { kind: 'name'; checkout: boolean }

interface Open { commit: MarkedCommit; at: Place; step: Step }

/** What was just done, with what may come next. */
interface Notice {
  title: string
  body?: string
  failed?: boolean
  next?: { label: string; open: Open }
}

/** How long a notice stays that asks for nothing. One with a next step stays until it is dismissed. */
const NOTICE_MS = 4000

/**
 * The menu of a commit and what follows from it, after the desktop's menu in `GitLogPanel.vue`: `open` shows it,
 * `sheet` and `notice` go into the screen (the notice under its list). `showDetails` is offered in the list only.
 */
export function useCommitMenu(path: string, showDetails?: (hash: string) => void) {
  const tr = useT()
  const [shown, setShown] = useState(false)
  // Kept while the sheet slides away.
  const [open, setOpen] = useState<Open | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const start = useCallback((next: Open) => {
    setNotice(null)
    setOpen(next)
    setShown(true)
  }, [])
  const say = useCallback((next: Notice) => {
    haptic(next.failed ? 'warning' : 'success')
    setNotice(next)
    AccessibilityInfo.announceForAccessibility([next.title, next.body].filter(Boolean).join('. '))
  }, [])
  useEffect(() => {
    if (!notice || notice.next || notice.failed) return
    const id = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(id)
  }, [notice])

  const openMenu = useCallback((commit: MarkedCommit, at: Place) => {
    haptic('select')
    start({ commit, at, step: { kind: 'menu' } })
  }, [start])
  const copy = useCallback(async (text: string, what: 'hash' | 'subject') => {
    try {
      await Clipboard.setStringAsync(text)
      say({ title: tr(`git.log.copied.${what}`) })
    } catch {
      say({ title: tr(`git.log.copyFailed.${what}`), failed: true })
    }
  }, [say, tr])

  return {
    openMenu,
    copy,
    sheet: open
      ? (
          <CommitSheet
            path={path}
            open={open}
            visible={shown}
            onClose={() => setShown(false)}
            onStep={step => setOpen({ ...open, step })}
            onCopy={copy}
            onDone={(n) => { setShown(false); say(n) }}
            onShowDetails={showDetails}
          />
        )
      : null,
    notice: notice ? <NoticeBar notice={notice} onNext={start} onDismiss={() => setNotice(null)} /> : null,
  }
}

function NoticeBar({ notice: n, onNext, onDismiss }: { notice: Notice; onNext: (open: Open) => void; onDismiss: () => void }) {
  const s = useStyles()
  const insets = useSafeAreaInsets()
  return (
    <View style={[s.notice, { paddingBottom: insets.bottom + space[2] }]}>
      <Banner
        tone={n.failed ? 'error' : 'info'}
        title={n.body ? n.title : undefined}
        message={n.body ?? n.title}
        action={n.next ? <Button label={n.next.label} size="sm" onPress={() => onNext(n.next!.open)} /> : undefined}
        onDismiss={onDismiss}
      />
    </View>
  )
}

function CommitSheet({ path, open, visible, onClose, onStep, onCopy, onDone, onShowDetails }: {
  path: string
  open: Open
  visible: boolean
  onClose: () => void
  onStep: (step: Step) => void
  onCopy: (text: string, what: 'hash' | 'subject') => void
  onDone: (notice: Notice) => void
  onShowDetails?: (hash: string) => void
}) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const { commit: c, at, step } = open
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const going = useRef(false)
  const [failed, setFailed] = useState<{ title: string; why: string } | null>(null)
  useEffect(() => { setFailed(null); setName('') }, [open])

  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const folder = projectName(path)
  const subject = c.subject || tr('git.noMessage')

  const run = async (title: string, action: () => Promise<Notice>) => {
    if (going.current) return
    going.current = true
    setBusy(true)
    setFailed(null)
    try {
      onDone(await action())
    } catch (e) {
      haptic('warning')
      setFailed({ title, why: messageOf(e) })
    } finally {
      going.current = false
      setBusy(false)
    }
  }
  // While git is at it the sheet stays: its answer has to land somewhere.
  const close = () => { if (!going.current) onClose() }

  const checkOutCommit = () => run(tr('git.log.checkoutFailed', { name: c.shortHash }), async () => {
    await goToCommit(backend, path, c)
    return {
      title: tr('git.log.checkedOut', { commit: c.shortHash }),
      body: tr('git.log.headDetached'),
      next: { label: tr('git.log.newBranchAction'), open: { commit: c, at, step: { kind: 'name', checkout: true } } },
    }
  })
  const checkOutBranch = (target: BranchTarget) => run(tr('git.log.checkoutFailed', { name: target.name }), async () =>
    ({ title: tr('git.log.switchedTo', { name: await goToBranch(backend, path, target) }) }))
  const create = (checkout: boolean) => {
    const branch = name.replace(/-+$/, '')
    if (!branch) return
    void run(tr('git.log.createFailed', { name: branch }), async () => {
      await branchAt(backend, path, branch, c, checkout)
      if (checkout) return { title: tr('git.log.switchedTo', { name: branch }) }
      return {
        title: tr('git.log.created', { name: branch }),
        next: { label: tr('git.log.checkout'), open: { commit: c, at, step: { kind: 'branch', target: { name: branch, remote: false } } } },
      }
    })
  }

  const problem = failed ? <Banner tone="error" title={failed.title} message={failed.why} style={s.problem} /> : null

  if (step.kind === 'name') {
    return (
      <Sheet visible={visible} onClose={close} title={tr('git.log.newBranch')}>
        <View style={s.form}>
          <TextField
            label={tr('m.tools.branchName')}
            hint={tr(step.checkout ? 'git.log.startsAtSwitch' : 'git.log.startsAt', { commit: c.shortHash, subject })}
            value={name}
            onChangeText={text => setName(typedName(text))}
            placeholder="feat/my-change"
            mono
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="done"
            editable={!busy}
            onSubmitEditing={() => create(step.checkout)}
          />
          {failed ? <Banner tone="error" title={failed.title} message={failed.why} /> : null}
          <Button label={tr('git.branches.create')} variant="primary" block disabled={!name} loading={busy} onPress={() => create(step.checkout)} />
        </View>
      </Sheet>
    )
  }

  if (step.kind !== 'menu') {
    const target = step.kind === 'branch' ? step.target : null
    return (
      <Sheet visible={visible} onClose={close} title={tr('git.log.commitNamed', { commit: c.shortHash })}>
        {problem}
        <ConfirmBox
          title={tr('git.log.checkoutAsk', { name: target?.name ?? c.shortHash })}
          message={target
            ? tr(target.remote ? 'git.log.checkoutRemoteBody' : 'git.log.checkoutBody', { folder, name: target.name })
            : tr('git.log.checkoutCommitBody', { folder, subject })}
          keepLabel={tr('common.actions.cancel')}
          actionLabel={tr('git.log.checkout')}
          danger={false}
          busy={busy}
          onKeep={onClose}
          onConfirm={() => void (target ? checkOutBranch(target) : checkOutCommit())}
        />
      </Sheet>
    )
  }

  const can = checkoutsOf(c, at)
  return (
    <Sheet visible={visible} onClose={onClose} title={subject}>
      <ListSection>
        {onShowDetails
          ? <ListRow title={tr('git.log.showDetails')} leading={<FileText {...gray} />} accessory="none" onPress={() => { onClose(); onShowDetails(c.hash) }} />
          : null}
        <ListRow title={tr('git.commit.copyHash')} detail={c.shortHash} leading={<Copy {...gray} />} accessory="none" onPress={() => { onClose(); onCopy(c.hash, 'hash') }} />
        {c.subject
          ? <ListRow title={tr('git.log.copySubject')} leading={<Copy {...gray} />} accessory="none" onPress={() => { onClose(); onCopy(c.subject, 'subject') }} />
          : null}
      </ListSection>
      <ListSection line>
        <ListRow title={tr('git.log.newBranchHere')} leading={<GitBranchPlus {...gray} />} accessory="none" onPress={() => onStep({ kind: 'name', checkout: false })} />
        {can.revision
          ? <ListRow title={tr('git.log.checkoutRevision')} detail={c.shortHash} leading={<GitCommitHorizontal {...gray} />} accessory="none" onPress={() => onStep({ kind: 'commit' })} />
          : null}
        {can.branches.map((target) => {
          const Icon = target.remote ? Cloud : GitBranch
          return (
            <ListRow
              key={`${target.remote}:${target.name}`}
              title={tr('m.tools.checkoutNamed', { name: target.name })}
              titleLines={2}
              leading={<Icon {...gray} />}
              accessory="none"
              onPress={() => onStep({ kind: 'branch', target })}
            />
          )
        })}
      </ListSection>
    </Sheet>
  )
}

const useStyles = makeStyles(() => ({
  notice: { paddingHorizontal: edge.start, paddingTop: space[2] },
  form: { gap: space[4] },
  problem: { marginBottom: space[4] },
}))
