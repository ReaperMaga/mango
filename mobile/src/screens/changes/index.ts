import { useMemo } from 'react'
import { backend } from '@/remote'
import { folderBusy } from '@/state/folderBusy'
import { createChanges, withMarks, type FolderState } from './folder'

export const changes = createChanges({ git: backend, working: folderBusy })

const NONE: FolderState = { known: undefined, error: null, pending: [], busy: null, notice: null }

/** A folder's changes as they are, with what was pressed and git has not done yet. */
export function useFolder(path: string): FolderState {
  const folder = changes.store(s => s.folders[path]) ?? NONE
  return useMemo(() => (folder.known ? { ...folder, known: withMarks(folder.known, folder.pending) } : folder), [folder])
}
