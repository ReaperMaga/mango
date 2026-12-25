import { useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { useFirstRead } from '@/remote/chatSync'
import { refreshAll, useCaughtUp } from '@/screens/lifecycle'
import { OFFLINE } from '@/screens/names'
import { placesOf } from '@/screens/places'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { makeStyles, space } from '@/theme'
import { Button, EmptyState, Status } from '@/ui'
import { whyMissing } from './missing'

/**
 * In place of a chat this phone does not have, opened from a notification or a link before its environment was read: that
 * it is being read, that it could not be, with a way to try again, or that it was deleted. A list without chats is the same
 * question: `gone` is what it says once every environment has answered.
 */
export function ChatMissing({ had = false, onBack, gone }: { /** It was shown here until now. */ had?: boolean; onBack?: () => void; gone?: ReactNode }) {
  const tr = useT()
  const s = useStyles()
  const envs = useEnvs(st => st.envs)
  const instances = useEnvs(st => st.instances)
  const status = useEnvs(st => st.status)
  const offline = useNetwork(st => st.online === false)
  const caughtUp = useCaughtUp(st => st.once)
  const reads = useFirstRead()
  const [trying, setTrying] = useState(false)
  const places = useMemo(() => placesOf(envs, instances), [envs, instances])
  const why = whyMissing({
    caughtUp,
    offline,
    had,
    envs: envs.map(e => status[e.id]?.state),
    reads: places.map(p => reads[`${p.env.id}/${p.instance}`]),
  })
  const again = async () => {
    setTrying(true)
    try { await refreshAll() } finally { setTrying(false) }
  }

  if (why === 'gone') {
    return gone ?? <EmptyState title={tr('m.composer.gone')} body={tr('m.composer.goneHint')} action={<Button label={tr('m.composer.goBack')} onPress={onBack} />} />
  }
  if (why === 'reading' && !trying) {
    return <View style={s.wait}><Status label={tr('shell.sidebar.loading')} tone="busy" /></View>
  }
  const problem = envs.map(e => status[e.id]).find(st => st?.state === 'error')?.message
  return (
    <EmptyState
      title={tr('m.home.unread')}
      body={offline ? `${OFFLINE.title}. ${OFFLINE.message}` : sayText(problem ?? '', tr) || tr('m.tools.noAnswer')}
      action={<Button label={tr('common.actions.retry')} loading={trying} onPress={() => void again()} />}
    />
  )
}

const useStyles = makeStyles(() => ({
  wait: { alignItems: 'center', paddingVertical: space[8] },
}))
