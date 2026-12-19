import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Mark, Group } from './organizer'

interface BoardPrefs {
  marks: Record<string, Mark>
  visited: number
  group: Group
  templates: string[]
  mark: (id: string, patch: Mark) => void
}

export const useBoard = create<BoardPrefs>()(persist(set => ({
  marks: {}, visited: 0, group: 'Status', templates: [],
  mark(id, patch) {
    set(s => ({ marks: { ...s.marks, [id]: { ...s.marks[id], ...patch } } }))
  },
}), { name: 'mission-control.v1', storage: createJSONStorage(() => AsyncStorage) }))
