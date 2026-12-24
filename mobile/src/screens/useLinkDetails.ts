import { useCallback, useEffect, useRef, useState } from 'react'
import type { LinkedItem } from '~/types/chat'
import { backend } from '@/remote'
import type { GhState } from '@/remote/github'
import { validRef } from '@/remote/forge'
import { useThreads } from '@/state/threads'

/**
 * The latest title and state of a chat's linked pull requests and issues, read through gh or glab in the
 * chat's environment each time the list opens (`open`); one linked while it is open is read alone, `refresh` reads
 * them all again. What comes back is also kept on the chat's links, so the list reads well offline next time. A
 * missing or signed-out CLI is an `error` to show, never a failure of the list itself.
 */
export function useLinkDetails(threadId: string, projectPath: string | null, links: LinkedItem[], open: boolean) {
  const [live, setLive] = useState<Record<string, GhState>>({})
  const [reading, setReading] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const asked = useRef(new Set<string>())
  /** Which opening of the list a read belongs to: what an earlier one brings is dropped. */
  const visit = useRef(0)
  const keys = links.map(l => l.key).join('\n')

  useEffect(() => {
    asked.current.clear()
    setReading(0)
    setError(null)
    return () => { visit.current++ }
  }, [open, projectPath, threadId])

  const read = useCallback((again: boolean) => {
    if (!open || !projectPath) return
    const wanted = links.filter(l => validRef(l) && (again || !asked.current.has(l.key)))
    if (!wanted.length) return
    const mine = visit.current
    for (const l of wanted) asked.current.add(l.key)
    setReading(n => n + 1)
    setError(null)
    void Promise.allSettled(wanted.map(l => backend.ghItem(projectPath, l))).then((results) => {
      if (visit.current !== mine) return
      const next: Record<string, GhState> = {}
      let failed: string | null = null
      results.forEach((r, i) => {
        const key = wanted[i]!.key
        if (r.status === 'rejected') {
          failed ??= r.reason instanceof Error ? r.reason.message : String(r.reason)
          return
        }
        next[key] = r.value
        const threads = useThreads.getState()
        const had = threads.rootOf(threadId)?.links?.find(l => l.key === key)
        if (had && (r.value.title !== had.title || r.value.state !== had.state || r.value.kind !== had.kind)) {
          threads.link(threadId, { ...had, kind: r.value.kind, title: r.value.title, state: r.value.state })
        }
      })
      setLive(prev => ({ ...prev, ...next }))
      if (failed) setError(failed)
      setReading(n => Math.max(0, n - 1))
    })
    // `keys` stands for `links`: a chat's array changes on every edit, its items rarely.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectPath, threadId, keys])

  useEffect(() => read(false), [read])

  return { live, loading: reading > 0, error, refresh: useCallback(() => read(true), [read]) }
}
