import { useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Attachment } from '~/types/chat'
import type { Criterion, Phase } from '~/types/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import { useT } from '@/i18n'
import { TeamInput } from '@/screens/TeamInput'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, edge, line, Text } from '@/ui'
import type { RunPartProps } from '../nav'
import { problemText } from '../problem'
import { canConfirm } from './facts'

const LIMIT = 2000

/** Under the page while the person confirms a check only they can make: what they verified, with files. */
export function ConfirmDock({ data, team, phase, criterion, onClose, onSent }: RunPartProps & {
  phase: Phase
  criterion: Criterion
  onClose: () => void
  onSent: () => void
}) {
  const t = useT()
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const [reason, setReason] = useState('')
  // What the person looked at: work done since is not what they confirm.
  const [revision, setRevision] = useState(phase.revision ?? 0)
  const [problem, setProblem] = useState<'' | 'stale' | 'failed'>('')
  const send = async (attachments: Attachment[], clear: () => void) => {
    const now = phase.revision ?? 0
    if (revision !== now || !canConfirm(data, phase, criterion)) {
      setRevision(now)
      setProblem('stale')
      return
    }
    setProblem('')
    const done = await team.act({
      kind: 'steer', team: data.team, payload: { kind: 'criterion', phase: phase.id, revision, id: criterion.id, summary: reason, attachments },
    })
    if (!done) return setProblem('failed')
    clear()
    onSent()
  }
  const message = problem === 'stale' ? t('runUI.stale') : problem === 'failed' && team.error ? problemText(team.error, t) : ''
  return (
    <View style={[s.dock, { paddingBottom: Math.max(insets.bottom, space[2]) }]}>
      {message ? <Banner tone="error" message={message} /> : null}
      <Text variant="label" numberOfLines={3}>{redactCredentials(criterion.description)}</Text>
      <TeamInput path={data.path} label={t('runUI.proof')} labelHidden autoFocus value={reason} disabled={team.busy} change={v => setReason(v.slice(0, LIMIT))}>
        {(blocked, files, clear) => (
          <ButtonRow style={s.buttons}>
            <Button size="sm" variant="ghost" label={t('common.actions.cancel')} disabled={team.busy} onPress={onClose} />
            <Button size="sm" variant="primary" label={t('runUI.check')} loading={team.busy} disabled={blocked || !reason.trim()} onPress={() => void send(files, clear)} />
          </ButtonRow>
        )}
      </TeamInput>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  dock: { gap: space[2], paddingHorizontal: edge.start, paddingTop: space[2], borderTopWidth: line.hair, borderTopColor: t.colors.lineSoft },
  buttons: { justifyContent: 'flex-end' },
}))
