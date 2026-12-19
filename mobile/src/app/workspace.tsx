import { useStrings } from '@/state/strings'
import { useCallback, useEffect, useState, useRef } from 'react'
import { usePreventRemove, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { backend, type GitWorktreeList } from '@/remote'
import type { GitTool, FileResult } from '@/remote/workspace'
import { useThreads, isBusy } from '@/state/threads'
import type { GhRun } from '~/types/ipc'
import { startPolling } from '@/screens/livePoll'
import { messageOf, projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { Banner, Button, ButtonRow, ListRow, ListSection, SearchField, Sheet, Text, TextField } from '@/ui'
import { ChatDiff } from '@/chat/ChatDiff'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { Terminal, Browser } from '@/screens/Terminal'
import { MediaPreview } from '@/screens/MediaPreview'

export default function Workspace() {
  const { path = '', tool = '', base = '' } = useLocalSearchParams<{ path: string; tool: string; base: string }>()
  const tr = useStrings()
  const title = tool === 'git' ? 'Branches and history' : tool === 'files' ? 'Files' : tool === 'browser' ? 'Browser' : tool === 'terminal' ? 'Terminal' : 'Actions'
  return <ScreenScroll>
    <Stack.Screen options={{ title: tr(title) }} />
    <Text variant="caption" tone="subtle">{projectName(path)}{backend.real ? '' : ' · ' + tr('Simulated')}</Text>
    {tool === 'git' ? <Git path={path} base={base} /> : tool === 'files' ? <Files path={path} />
      : tool === 'browser' ? <Browser path={path} /> : tool === 'terminal' ? <Terminal path={path} /> : <Actions path={path} />}
  </ScreenScroll>
}

function Actions({ path }: { path: string }) {
  const router = useRouter()
  const tr = useStrings()
  const [runs, setRuns] = useState<GhRun[]>([])
  const [branch, setBranch] = useState('')
  const [query, search] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const last = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++last.current
    setLoading(true)
    try {
      const result = await backend.ghRuns(path, branch || undefined)
      if (last.current === id) { setRuns(result); setError('') }
    } catch (e) { if (last.current === id) setError(messageOf(e)) }
    finally { if (last.current === id) setLoading(false) }
  }, [path, branch])
  useFocusEffect(useCallback(() => startPolling(refresh, 30000, { immediate: true }), [refresh]))
  const visible = runs.filter(r => (!branch || r.headBranch === branch) &&
    [r.title, r.workflow, r.headBranch, r.state].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <>
    <SearchField label={tr('Search recent runs')} value={query} onChangeText={search} />
    <ButtonRow>
      <Button label={branch || tr('Current branch')} onPress={() => {
        if (branch) setBranch('')
        else void backend.gitState(path).then(g => setBranch(g.branch ?? ''), e => setError(messageOf(e)))
      }} variant={branch ? 'primary' : 'secondary'} />
      <Button label={tr('Refresh')} onPress={refresh} loading={loading} />
    </ButtonRow>
    {error ? <Banner message={error} /> : null}
    <ListSection title={tr(branch ? 'Current branch' : 'All branches')}>
      {visible.map(r => <ListRow key={r.id} title={r.workflow + ' #' + r.number}
        subtitle={[r.title, r.headBranch, r.event].filter(Boolean).join(' · ')} subtitleLines={2}
        subtitleTone={r.state === 'failure' ? 'error' : 'subtle'} detail={tr(r.state)}
        onPress={() => router.push({ pathname: '/release', params: { path, key: 'run:' + r.id } })} />)}
      {!visible.length ? <ListRow title={tr(loading ? 'Reading runs…' : 'No matching runs')} /> : null}
    </ListSection>
  </>
}

function Git({ path, base }: { path: string; base: string }) {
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
  const act = async (tool: GitTool) => {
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
      <Text variant="monoSm">{remove}</Text>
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

function Files({ path }: { path: string }) {
  const tr = useStrings()
  const [file, setFile] = useState('')
  const [folder, setFolder] = useState('')
  const [data, setData] = useState<FileResult>({})
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState(false)
  const [query, search] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [discard, setDiscard] = useState(false)
  const dirty = file && !data.media && draft !== data.content
  usePreventRemove(!!dirty, () => {
    setDiscard(true)
    setError(tr('Unsaved changes. Save the file or tap Discard edits to leave.'))
  })
  const visit = async (name: string, directory: boolean, save = false) => {
    setError('')
    setBusy(true)
    try {
      const result = await backend.projectFile(path, save ? { kind: 'save', file, version: data.version!, content: draft }
        : { kind: directory ? 'list' : /\.(mp3|wav|m4a|mp4|mov|webm)$/i.test(name) ? 'media' : 'read', file: name })
      setData(result)
      setDraft(result.content ?? '')
      setPreview(false)
      setDiscard(false)
      setFile(directory ? '' : name)
      search('')
      if (directory) setFolder(name)
    } catch (e) { setError(messageOf(e)) }
    finally { setBusy(false) }
  }
  useEffect(() => { void visit('', true) }, [path])
  return <>
    {error ? <Banner tone="error" message={error} /> : null}
    <Text variant="monoSm">{file || folder || '/'}</Text>
    {/(^|\/)\.env/.test(file) ? <Banner message={tr('Sensitive file. Changes stay in memory until saved.')} /> : null}
    {dirty && discard ? <Button label={tr('Keep editing')} onPress={() => { setDiscard(false); setError('') }} /> : null}
    {folder || file ? <ButtonRow>
      <Button label={tr(discard && dirty ? 'Discard edits' : 'Up')} disabled={busy}
        onPress={() => dirty && !discard ? setDiscard(true) : void visit(file ? folder : folder.split('/').slice(0, -1).join('/'), true)} />
      {file && !data.media ? <Button label={tr('Save')} disabled={!dirty || busy} variant="primary" onPress={() => void visit(file, false, true)} /> : null}
      {/\.md$/i.test(file) ? <Button label={tr(preview ? 'Edit' : 'Preview')} onPress={() => setPreview(!preview)} /> : null}
    </ButtonRow> : null}
    {data.media ? <MediaPreview data={data.media} extension={file.split('.').pop()!.toLowerCase()} /> : file ? preview ? <ChatMarkdown text={draft} /> :
      <TextField multiline autoCorrect={false} autoCapitalize="none" mono value={draft} editable={!busy} onChangeText={v => { setDraft(v); if (discard) { setDiscard(false); setError('') } }} />
      : <>
        <SearchField label={tr('Filter folder')} value={query} onChangeText={search} />
        <ListSection title={tr(busy ? 'Reading…' : 'Project files')}>
          {data.entries?.filter(e => e.name.toLowerCase().includes(query.toLowerCase())).map(e =>
            <ListRow key={e.name} mono title={e.name + (e.folder ? '/' : '')} disabled={busy}
              onPress={() => void visit([folder, e.name].filter(Boolean).join('/'), e.folder)} />)}
        </ListSection>
      </>}
  </>
}
