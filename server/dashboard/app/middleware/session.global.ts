import { useSession } from '@/stores/session'
import { localPath } from '@/utils/next'

declare module 'vue-router' {
  interface RouteMeta {
    /** Shown to someone signed out too. */
    open?: boolean
    /** Owners and admins only: others are told so on the page itself. */
    admin?: boolean
  }
}

/** Who may see what: a new server sets itself up first, someone signed out signs in and comes back. */
export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSession()
  if (!session.state) {
    try { await session.load() } catch { return session.boot() }
  }
  const { needsSetup, me } = session.state!
  if (needsSetup) return to.path === '/setup' ? undefined : navigateTo('/setup', { replace: true })
  if (to.path === '/setup') return navigateTo('/', { replace: true })
  if (me) return to.path === '/login' ? navigateTo(localPath(to.query.next), { replace: true }) : undefined
  if (!to.meta.open) return navigateTo({ path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } }, { replace: true })
})
