import { useLocalSearchParams } from 'expo-router'
import { ChangesPage } from '@/screens/changes/ChangesPage'

/** The changes of a project or a worktree (`path`), opened from it or from a chat (`chat`). */
export default function ChangesScreen() {
  const { path = '', chat = '' } = useLocalSearchParams<{ path: string; chat?: string }>()
  return <ChangesPage key={path} path={path} chat={chat} />
}
