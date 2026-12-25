import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, usePreventRemove, useRouter } from 'expo-router'
import type { Orchestration } from '~/types/orchestration'
import { useT } from '@/i18n'
import { HeaderButton } from '@/screens/Screen'
import { space } from '@/theme'
import { Banner, Button, haptic, Sheet, Text } from '@/ui'
import type { RunPartProps } from '../nav'
import { problemText } from '../problem'
import { mayEdit } from './entries'
import { breaksTeam, changes, editAction, withEdits, type Edit } from './edits'

/**
 * A form over a resting run: what is changed shows at once and goes to the environment together, with Save in the header.
 * Leaving with something unsaved asks first. `ui` holds the header's button, the question and why a save failed.
 */
export function useRunEdits({ data, team: state }: RunPartProps): { run: Orchestration; change: (edit: Edit) => void; ui: ReactNode } {
  const t = useT()
  const router = useRouter()
  const [edits, setEdits] = useState<Edit[]>([])
  const [failed, setFailed] = useState(false)
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  /** Where to go once nothing holds the page any more. */
  const [gone, setGone] = useState<(() => void) | null>(null)
  const run = useMemo(() => withEdits(data.run, edits), [data.run, edits])
  const dirty = useMemo(() => changes(data.run, edits), [data.run, edits])
  const blocked = !mayEdit(data) || breaksTeam(data.run, run)
  usePreventRemove(dirty, ({ repeat }) => { haptic('warning'); setLeaving(() => repeat) })
  useEffect(() => { if (gone && !dirty) gone() }, [gone, dirty])

  const save = async (go: () => void) => {
    setFailed(false)
    if (await state.act(editAction(data.team, edits))) {
      haptic('success')
      setEdits([])
      setLeaving(null)
      setGone(() => go)
    } else {
      setFailed(true)
      // The edits are made again on the run as it is now.
      void state.reload()
      setLeaving(null)
      haptic('warning')
    }
  }
  return {
    run,
    change: edit => setEdits(now => [...now, edit]),
    ui: (
      <>
        <Stack.Screen
          options={{ headerRight: dirty || mayEdit(data)
            ? () => <HeaderButton strong label={t('common.actions.save')} disabled={!dirty || blocked || state.busy} onPress={() => { void save(() => router.back()) }} />
            : undefined }}
        />
        {failed ? <Banner tone="error" title={t('m.runMenu.settingsFailed')} message={problemText(state.error, t)} onDismiss={() => setFailed(false)} /> : null}
        <Sheet visible={!!leaving} title={t('m.runMenu.unsaved')} closeLabel={t('m.tools.keepEditing')} onClose={() => setLeaving(null)}>
          <View style={{ gap: space[4] }}>
            <Text variant="bodySm" tone="muted">{t('m.runMenu.unsavedHint')}</Text>
            <View style={{ gap: space[2] }}>
              <Button variant="primary" block label={t('common.actions.save')} disabled={blocked} loading={state.busy} onPress={() => { if (leaving) void save(leaving) }} />
              <Button variant="danger" block label={t('m.tools.discard')} disabled={state.busy} onPress={() => { setEdits([]); setGone(() => leaving); setLeaving(null) }} />
              <Button variant="ghost" block label={t('m.tools.keepEditing')} onPress={() => setLeaving(null)} />
            </View>
          </View>
        </Sheet>
      </>
    ),
  }
}
