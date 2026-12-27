import { useSession } from '@/stores/session'
import { ApiError } from '@/api/http'
import { reason } from '@/api/errors'

/** The browser tab's title, and what a screen reader hears after a move. */
export function useTitle(title: () => string) {
  const { t } = useI18n()
  useHead({ title: () => `${title()} · ${t('dashboard.title')}` })
}

/** Something the server knows: read when the page opens and again once the server is back. What was read stays while it is read again. */
export function useRead<T>(read: () => Promise<T>) {
  const session = useSession()
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  let turn = 0
  async function load() {
    const mine = ++turn
    loading.value = true
    try {
      const got = await read()
      if (mine !== turn) return
      data.value = got
      error.value = null
    } catch (e) {
      // The bar at the top says it when the server is away; what is on the page stays.
      if (mine === turn && !(data.value && e instanceof ApiError && e.status === 0)) error.value = reason(e)
    } finally {
      if (mine === turn) loading.value = false
    }
  }
  onMounted(load)
  watch(() => session.back, load)
  return { data, error, loading, load }
}

/** One thing done at a time: whether it runs, and what went wrong. Answers whether it worked. */
export function useDo() {
  const busy = ref<string | null>(null)
  const error = ref<string | null>(null)
  async function run(what: string, work: () => Promise<unknown>): Promise<boolean> {
    if (busy.value) return false
    busy.value = what
    error.value = null
    try {
      await work()
      return true
    } catch (e) {
      error.value = reason(e)
      return false
    } finally {
      busy.value = null
    }
  }
  return { busy, error, run }
}
