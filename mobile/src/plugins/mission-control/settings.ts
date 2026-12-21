import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Mark, Group } from './organizer'

export interface BoardView {
  name: string
  group: Group
  project: string | null
  tag: string
  focus: boolean
  query: string
  filter: typeof import('./board').primary[number] | null
}

interface BoardPrefs {
  views: BoardView[]
  marks: Record<string, Mark>
  visited: number
  group: Group
  templates: string[]
  /** Orchestrators hidden from the board on this device, by run ID. The run and its chats stay unchanged. */
  settledRuns: string[]
  settleRun: (id: string, settled: boolean) => void
  mark: (id: string, patch: Mark) => void
}

export const useBoard = create<BoardPrefs>()(persist(set => ({
  marks: {}, views: [], visited: 0, group: 'Status', templates: [], settledRuns: [],
  settleRun(id, settled) {
    set(s => ({ settledRuns: settled ? [...new Set([...s.settledRuns, id])] : s.settledRuns.filter(r => r !== id) }))
  },
  mark(id, patch) {
    set(s => ({ marks: { ...s.marks, [id]: { ...s.marks[id], ...patch } } }))
  },
}), { name: 'mission-control.v1', storage: createJSONStorage(() => AsyncStorage) }))
