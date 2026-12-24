import { useCallback, useRef, useState } from 'react'
import { useFocusEffect, useRouter } from 'expo-router'
import { parseEnvPath } from '~/utils/envPath'
import { useT } from '@/i18n'
import { backend, type GitWorktreeList } from '@/remote'
import type { GitTool as Tool } from '@/remote/workspace'
import { isBusy, useThreads } from '@/state/threads'
import { ChatDiff } from '@/chat/ChatDiff'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf } from '@/screens/names'
import { Banner, Button, ButtonRow, ListRow, ListSection, SearchField, Sheet, TextField } from '@/ui'

/** A worktree's folder as the environment has it. */
const dirOf = (path: string) => parseEnvPath(path)?.dir ?? path

/** A project's branches, worktrees and history. `base`: the branch a merged pull request went into, to switch to and pull. */
export function GitTool({ path, base }: { path: string; base: string }) {
  const router = useRouter()
  const tr = useT()
  const [list, setList] = useState<GitWorktreeList>()
  const [branch, setBranch] = useState('')
  const [current, setCurrent] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [query, search] = useState('')
  const [commit, setCommit] = useState<{ sha: string; files: string[] }>()
  const [diff, setDiff] = useState<string>()
  const [diffError, setDiffError] = useState('')
  const activeCommit = useRef('')
  /** What the last action said, or why it failed. */
  const [status, setStatus] = useState<{ text: string; failed?: boolean }>()
  const [busy, setBusy] = useState(false)
  /** The worktree to remove, kept while the sheet that asks slides away. */
  const [tree, setTree] = useState('')
  const [asking, setAsking] = useState(false)
  const fail = (e: unknown) => setStatus({ text: messageOf(e), failed: true })
  const refresh = useCallback(async () => {
    const [trees, git, log] = await Promise.all([backend.gitWorktrees(path), backend.gitState(path), backend.gitTool(path, { kind: 'history' }).catch(() => '')])
    setList(trees)
    setCurrent(git.branch)
    setHistory(log.split('\n').filter(Boolean))
  }, [path])
  useFocusEffect(useCallback(() => { void refresh().catch(fail) }, [refresh]))
  const act = async (tool: Tool) => {
    setBusy(true)
    setStatus(undefined)
    if (tool.kind === 'show') setDiffError('')
    try {
      const s = useThreads.getState()
      const folder = tool.kind === 'remove' ? tool.path : path
      if (tool.kind !== 'show' && tool.kind !== 'commitFiles' && Object.values(s.threads).some(c => (c.worktree ?? c.projectPath) === folder && (s.elsewhere[c.id] || isBusy(c)))) {
        throw new Error(tr('m.git.folderBusy'))
      }
      const result = await backend.gitTool(path, tool)
      if (tool.kind === 'commitFiles') {
        activeCommit.current = tool.sha
        setCommit({ sha: tool.sha, files: [...new Set(result.split('\0').filter(Boolean))] })
      } else if (tool.kind === 'show') {
        if (activeCommit.current === tool.sha) setDiff(result)
      } else { setStatus({ text: result || tr('common.actions.done') }); setBranch(''); setAsking(false) }
    } catch (e) {
      if (tool.kind === 'show') {
        if (activeCommit.current === tool.sha) setDiffError(messageOf(e))
      } else fail(e)
    } finally {
      if (tool.kind !== 'show' && tool.kind !== 'commitFiles') await refresh().catch(fail)
      setBusy(false)
    }
  }
  return <>
    {status && !asking ? <Banner tone={status.failed ? 'error' : undefined} message={status.text} /> : null}
    {base ? <Button disabled={busy} label={`${tr('m.git.switchAndPull')} · ${base}`} onPress={() => void act({ kind: 'afterMerge', branch: base })} /> : null}
    <ButtonRow>{(['fetch', 'pull'] as const).map(kind => <Button key={kind} label={tr(kind === 'fetch' ? 'git.branches.fetch' : 'm.git.pull')} disabled={busy} onPress={() => void act({ kind })} />)}</ButtonRow>
    <TextField label={tr('git.log.newBranch')} mono autoCapitalize="none" value={branch} onChangeText={setBranch} />
    <Button disabled={busy || !branch.trim()} label={tr('m.git.createAndSwitch')} onPress={() => void act({ kind: 'create', branch })} />
    <ListSection title={tr('git.branches.title')}>
      {list?.branches.map(name => <ListRow title={name} mono key={name} disabled={busy} accessory={current === name ? 'check' : 'none'}
        onPress={() => { if (current !== name) void act({ kind: 'switch', branch: name }) }} />)}
    </ListSection>
    <ListSection title={tr('worktrees.title')} footer={tr('m.git.worktreesHint')}>
      {list?.worktrees.map(w => <ListRow title={w.branch ?? tr('m.git.detached')} subtitle={dirOf(w.path)} key={w.path}
        onPress={() => router.push({ pathname: '/project', params: { path: w.path } })}
        onLongPress={!w.isMain && w.path !== path ? () => { setStatus(undefined); setTree(w.path); setAsking(true) } : undefined} />)}
    </ListSection>
    <Sheet visible={asking} onClose={() => { if (!busy) setAsking(false) }} title={tr('worktrees.end.action')}>
      {status?.failed ? <Banner tone="error" message={status.text} /> : null}
      <ConfirmBox
        title={tr('m.git.confirmRemoveWorktree')}
        message={tr('m.git.removeWorktreeNote', { path: dirOf(tree) })}
        actionLabel={tr('worktrees.end.action')}
        busy={busy}
        onKeep={() => setAsking(false)}
        onConfirm={() => void act({ kind: 'remove', path: tree })}
      />
    </Sheet>
    <SearchField label={tr('m.git.searchHistory')} value={query} onChangeText={search} />
    <ListSection title={tr('m.git.history')}>
      {history.filter(line => line.toLowerCase().includes(query.toLowerCase())).map(line => {
        const [sha = '', date, ...subject] = line.split('\t')
        return <ListRow key={sha} title={subject.join(' ')} subtitle={sha.slice(0, 8) + ' · ' + date} disabled={busy}
          onPress={() => void act({ kind: 'commitFiles', sha })} />
      })}
    </ListSection>
    {commit ? <Sheet visible title={`${tr('git.log.commit')} · ${commit.sha.slice(0, 8)}`} size="large" scroll={diff === undefined}
      action={diff !== undefined ? <Button label={tr('shell.tools.files')} size="sm" onPress={() => setDiff(undefined)} /> : null}
      onClose={() => { activeCommit.current = ''; setCommit(undefined); setDiff(undefined); setDiffError('') }}>
      {diffError ? <Banner tone="error" message={diffError} /> : null}
      {diff !== undefined ? <ChatDiff text={diff} error={null} fill /> : <ListSection title={tr('shell.tools.files')}>
        {commit.files.length ? commit.files.map(file => <ListRow key={file} title={file} mono disabled={busy}
          onPress={() => void act({ kind: 'show', sha: commit.sha, file })} />) : <ListRow title={tr('git.panel.noChanges')} />}
      </ListSection>}
    </Sheet> : null}
  </>
}
