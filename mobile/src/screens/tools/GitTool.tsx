import { useCallback, useRef, useState } from 'react'
import { useFocusEffect, useRouter } from 'expo-router'
import { backend, type GitWorktreeList } from '@/remote'
import type { GitTool as Tool } from '@/remote/workspace'
import { useStrings } from '@/state/strings'
import { isBusy, useThreads } from '@/state/threads'
import { ChatDiff } from '@/chat/ChatDiff'
import { messageOf } from '@/screens/names'
import { Banner, Button, ButtonRow, ListRow, ListSection, SearchField, Sheet, Text, TextField } from '@/ui'

/** A project's branches, worktrees and history. `base`: the branch a merged pull request went into, to switch to and pull. */
export function GitTool({ path, base }: { path: string; base: string }) {
  const router = useRouter()
  const tr = useStrings()
  const [list, setList] = useState<GitWorktreeList>()
  const [branch, setBranch] = useState('')
  const [current, setCurrent] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [query, search] = useState('')
  const [commit, setCommit] = useState<{ sha: string; files: string[] }>()
  const [diff, setDiff] = useState<string>()
  const [diffError, setDiffError] = useState('')
  const activeCommit = useRef('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState('')
  const refresh = useCallback(async () => {
    const [trees, git, log] = await Promise.all([backend.gitWorktrees(path), backend.gitState(path), backend.gitTool(path, { kind: 'history' }).catch(() => '')])
    setList(trees)
    setCurrent(git.branch)
    setHistory(log.split('\n').filter(Boolean))
  }, [path])
  useFocusEffect(useCallback(() => { void refresh().catch(e => setStatus(messageOf(e))) }, [refresh]))
  const act = async (tool: Tool) => {
    setBusy(true)
    setStatus('')
    if (tool.kind === 'show') setDiffError('')
    try {
      const s = useThreads.getState()
      const folder = tool.kind === 'remove' ? tool.path : path
      if (tool.kind !== 'show' && tool.kind !== 'commitFiles' && Object.values(s.threads).some(c => (c.worktree ?? c.projectPath) === folder && (s.elsewhere[c.id] || isBusy(c)))) {
        throw new Error('Wait for the active run in this folder to finish.')
      }
      const result = await backend.gitTool(path, tool)
      if (tool.kind === 'commitFiles') {
        activeCommit.current = tool.sha
        setCommit({ sha: tool.sha, files: [...new Set(result.split('\0').filter(Boolean))] })
      } else if (tool.kind === 'show') {
        if (activeCommit.current === tool.sha) setDiff(result)
      } else { setStatus(result || 'Done'); setBranch(''); setRemove('') }
    } catch (e) {
      if (tool.kind === 'show') {
        if (activeCommit.current === tool.sha) setDiffError(messageOf(e))
      } else setStatus(messageOf(e))
    } finally {
      if (tool.kind !== 'show' && tool.kind !== 'commitFiles') await refresh().catch(e => setStatus(messageOf(e)))
      setBusy(false)
    }
  }
  return <>
    {status ? <Banner message={status} /> : null}
    {base ? <Button disabled={busy} label={tr('Switch and pull') + ' · ' + base} onPress={() => void act({ kind: 'afterMerge', branch: base })} /> : null}
    <ButtonRow>{(['fetch', 'pull'] as const).map(kind => <Button key={kind} label={kind === 'fetch' ? 'Fetch' : tr('Pull · fast-forward only')} disabled={busy} onPress={() => void act({ kind })} />)}</ButtonRow>
    <TextField label={tr('New branch')} mono autoCapitalize="none" value={branch} onChangeText={setBranch} />
    <Button disabled={busy || !branch.trim()} label={tr('Create and switch')} onPress={() => void act({ kind: 'create', branch })} />
    <ListSection title={tr('Branches')}>
      {list?.branches.map(name => <ListRow title={name} mono key={name} disabled={busy} accessory={current === name ? 'check' : 'none'}
        onPress={() => { if (current !== name) void act({ kind: 'switch', branch: name }) }} />)}
    </ListSection>
    <ListSection title={tr('Worktrees')} footer={tr('Long press a linked worktree to remove it. Git keeps the branch.')}>
      {list?.worktrees.map(w => <ListRow title={w.branch ?? tr('Detached')} subtitle={w.path} key={w.path}
        onPress={() => router.push({ pathname: '/project', params: { path: w.path } })}
        onLongPress={!w.isMain && w.path !== path ? () => setRemove(w.path) : undefined} />)}
    </ListSection>
    {remove ? <>
      <Text>{tr('Remove this worktree and its files?')}</Text>
      <Text variant="mono">{remove}</Text>
      <ButtonRow><Button disabled={busy} variant="danger" label={tr('Remove worktree')} onPress={() => void act({ kind: 'remove', path: remove })} />
        <Button label={tr('Cancel')} onPress={() => setRemove('')} /></ButtonRow>
    </> : null}
    <SearchField label={tr('Search last 100 commits')} value={query} onChangeText={search} />
    <ListSection title={tr('History')}>
      {history.filter(line => line.toLowerCase().includes(query.toLowerCase())).map(line => {
        const [sha = '', date, ...subject] = line.split('\t')
        return <ListRow key={sha} title={subject.join(' ')} subtitle={sha.slice(0, 8) + ' · ' + date} disabled={busy}
          onPress={() => void act({ kind: 'commitFiles', sha })} />
      })}
    </ListSection>
    {commit ? <Sheet visible title={tr('Commit') + ' · ' + commit.sha.slice(0, 8)} size="large" scroll={diff === undefined}
      action={diff !== undefined ? <Button label={tr('Files')} size="sm" onPress={() => setDiff(undefined)} /> : null}
      onClose={() => { activeCommit.current = ''; setCommit(undefined); setDiff(undefined); setDiffError('') }}>
      {diffError ? <Banner tone="error" message={diffError} /> : null}
      {diff !== undefined ? <ChatDiff text={diff} error={null} fill /> : <ListSection title={tr('Files')}>
        {commit.files.length ? commit.files.map(file => <ListRow key={file} title={file} mono disabled={busy}
          onPress={() => void act({ kind: 'show', sha: commit.sha, file })} />) : <ListRow title={tr('No changes')} />}
      </ListSection>}
    </Sheet> : null}
  </>
}
