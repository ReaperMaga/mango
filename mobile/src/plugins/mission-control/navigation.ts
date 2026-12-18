const source = 'mission-control'

// Keep the origin on this route only. Children, notifications and later visits to
// the same chat should still use the normal navigation history.
export function missionControlChat(id: string) {
  return { pathname: '/chat/[id]', params: { id, from: source } } as const
}

export function missionControlReturn(from: unknown, enabled: boolean) {
  return enabled && from === source ? '/plugins/mission-control' as const : undefined
}
