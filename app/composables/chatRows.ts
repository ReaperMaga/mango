import type { ComputedRef, InjectionKey } from 'vue'
import type { Thread } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { parseEnvPath } from '~/utils/envPath'

/**
 * What a chat's step rows need from the chat around them, provided once per message (ChatMessage):
 * the folders its agent works in (a command's leading `cd` into one of them is left out of the row)
 * and the chat's id (the links it holds, for a created pull request's pill).
 */
export interface ChatRows {
  folders: ComputedRef<string[]>
  threadId: ComputedRef<string>
}

export const chatRowsKey: InjectionKey<ChatRows> = Symbol('chat-rows')

/**
 * The folders a chat's agent works in: where it runs now, its project and its worktree. A remote project's
 * are also given as the folder inside its environment, which is what the agent writes after `cd`.
 */
export function useChatFolders(thread: () => Thread): ComputedRef<string[]> {
  const threads = useThreads()
  return computed(() => {
    const t = thread()
    return [threads.workdirFor(t.id), t.projectPath, t.worktree]
      .flatMap(p => (p ? [p, parseEnvPath(p)?.dir ?? ''] : []))
      .filter(Boolean)
  })
}
