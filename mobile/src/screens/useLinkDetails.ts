import { useEffect } from 'react'
import type { LinkedItem } from '~/types/chat'
import { validRef } from '@/remote/forge'
import { useLinks } from '@/state/links'

/**
 * A chat's linked pull requests and issues, read whole while their list is open: titles, states, branches, checks and
 * reviews come from the last read (`useLinks`), as on the desktop. `refresh` reads them all again. A missing or
 * signed-out CLI is an `error` to show, never a failure of the list itself.
 */
export function useLinkDetails(threadId: string, projectPath: string, links: LinkedItem[], open: boolean) {
  const details = useLinks(st => st.details)
  const readable = links.filter(validRef)
  const keys = readable.map(l => l.key).join('\n')

  useEffect(() => {
    if (open) for (const l of readable) void useLinks.getState().load(threadId, l, projectPath)
    // `keys` stands for `readable`: a chat's array changes on every edit, its items rarely.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectPath, threadId, keys])

  return {
    details,
    loading: readable.some(l => details[l.key]?.loading),
    error: readable.map(l => details[l.key]?.error).find(Boolean) ?? null,
    refresh: () => { for (const l of readable) void useLinks.getState().load(threadId, l, projectPath, true) },
  }
}
