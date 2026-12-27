import { useSession } from '@/stores/session'

/** Reads again now and then, while the page is looked at and the server is there. */
export function usePoll(read: () => Promise<unknown>, every: number) {
  const session = useSession()
  let timer: ReturnType<typeof setTimeout> | undefined
  let over = false
  const next = () => {
    clearTimeout(timer)
    if (!over) timer = setTimeout(async () => {
      if (!document.hidden && !session.down) await read().catch(() => {})
      next()
    }, every)
  }
  onMounted(next)
  onBeforeUnmount(() => { over = true; clearTimeout(timer) })
}
