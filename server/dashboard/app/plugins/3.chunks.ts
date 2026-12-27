import { watchers } from '@/api/http'
import { useSession } from '@/stores/session'

/**
 * A page's code did not arrive: the connection broke, or the server was updated and the old files are gone. Both end with
 * loading the page anew, as a browser never asks again for a module that failed. But only once the server answers: a reload
 * before that would leave the browser's own error page, or an empty one. Until then the page people were on stays.
 */
const TRIED = 'mango.reloads'
export default defineNuxtPlugin((nuxt) => {
  const session = useSession()
  const router = useRouter()
  const failed = new Set<unknown>()
  let here = false
  nuxt.hook('app:chunkError', ({ error }: { error: unknown }) => { failed.add(error) })
  nuxt.hook('page:finish', () => {
    here = true
    sessionStorage.removeItem(TRIED)
  })
  // Nuxt answers a first page that failed with its own error page, which would stand there while this waits.
  const shown = useError()
  watch([shown, () => session.stuck], () => { if (session.stuck && shown.value) void clearError() }, { flush: 'sync' })

  let going = ''
  router.onError(async (error, to) => {
    if (!failed.has(error) && !/dynamically imported module|Importing a module script/i.test(String(error?.message))) return
    const waiting = !!going
    going = to.fullPath
    if (waiting) return
    if (!here) session.stuck = true
    // Each try in a row waits longer, so a file that is really missing never makes a page that reloads all the time.
    const tries = Number(sessionStorage.getItem(TRIED)) || 0
    sessionStorage.setItem(TRIED, String(tries + 1))
    await new Promise(r => setTimeout(r, Math.min(tries * 2000, 20_000)))
    try { await session.load() }
    catch {
      const before = session.back
      watchers.unreachable()
      await new Promise<void>((done) => { const stop = watch(() => session.back, (n) => { if (n > before) { stop(); done() } }) })
    }
    if (going === location.pathname + location.search + location.hash) location.reload()
    else location.assign(going)
  })
})
