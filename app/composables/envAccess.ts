import { t } from '~/i18n'
import type { EnvHost } from '~/types/ipc'
import type { EnvAccess } from '~/types/mangoCloud'

/** Who else is in an environment on a Mango Cloud, as far as this person may know. Null where nobody says. */
export function accessWord(access: EnvAccess | null | undefined): string | null {
  if (!access) return null
  const { owner, people } = access
  if (owner) return t('envs.access.from', { name: owner.name })
  if (!people.length) return t('envs.access.onlyYou')
  return people.length > 3 ? t('envs.access.youAnd', people.length) : t('envs.access.youWith', { names: people.join(', ') })
}

/**
 * Someone else's, on Mango Cloud's dashboard: they let this person in to use it. Its entry, its setup, its share links and
 * who is in stay with them (the server refuses it, `needs` in server/src/envs.rs). Never on a computer, whose list is its user's.
 */
export const isGuest = (host: EnvHost | null | undefined) => !!host?.access?.owner
