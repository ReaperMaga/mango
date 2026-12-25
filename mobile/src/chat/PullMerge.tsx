import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { GitMerge } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import type { GhMergeMethod } from '~/types/ipc'
import { useT } from '@/i18n'
import type { GhDetail } from '@/remote/github'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf } from '@/screens/names'
import { useLinks } from '@/state/links'
import { makeStyles, space } from '@/theme'
import { Button, Segmented, Sheet, Status, Text, haptic } from '@/ui'
import { defaultMethod, mergeMethodsOf, mergeQuestion, mergeStatus, mergeUnavailable, mergeWarning } from './pulls'

export interface PullMergeProps {
  threadId: string
  link: LinkedItem
  item: GhDetail
  projectPath: string
}

/**
 * Merging an open pull request or GitLab merge request (the desktop's `LinksVerdict.vue`), docked under its screen:
 * whether GitHub or GitLab would take it now, and the merge button. Merging asks once more first, in a sheet where the
 * method is picked among the ones the repository allows (GitLab: merge or squash): it changes the base branch for everyone.
 */
export function PullMerge({ threadId, link, item, projectPath }: PullMergeProps) {
  const tr = useT()
  const s = useStyles()
  const status = mergeStatus(item)
  const unavailable = mergeUnavailable(item)
  const allowed = mergeMethodsOf(item)
  const [method, setMethod] = useState<GhMergeMethod>(() => defaultMethod(item))
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (!allowed.includes(method)) setMethod(defaultMethod(item)) }, [allowed.join(','), method, item])
  // The branch moved under an open question: ask again with what is true now.
  useEffect(() => { if (!busy) setAsking(false) }, [item.headSha]) // eslint-disable-line react-hooks/exhaustive-deps

  const merge = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await useLinks.getState().merge(threadId, link, projectPath, method)
      haptic('success')
    } catch (e) {
      haptic('warning')
      setError(messageOf(e))
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <View style={s.root}>
      <View accessible accessibilityRole="summary" accessibilityLiveRegion="polite" accessibilityLabel={`${status.title}. ${status.detail}`}>
        <Status label={status.title} tone={status.tone} />
        <Text variant="caption" tone="subtle">{status.detail}</Text>
      </View>

      {unavailable
        ? <Text variant="caption" tone="muted">{unavailable}</Text>
        : (
            <Button
              label={tr(`links.merge.action.${method}`)}
              icon={GitMerge}
              variant="primary"
              disabled={!status.ready}
              loading={busy}
              block
              onPress={() => { setError(null); haptic('select'); setAsking(true) }}
            />
          )}

      {error ? <Text variant="caption" tone="error" selectable accessibilityRole="alert">{error}</Text> : null}

      <Sheet visible={asking} onClose={() => { if (!busy) setAsking(false) }} title={tr('links.merge.label')}>
        <View style={s.sheet}>
          {allowed.length > 1
            ? (
                <View style={s.methods}>
                  <Segmented
                    label={tr('links.merge.methodMenu')}
                    value={method}
                    onChange={setMethod}
                    options={allowed.map(m => ({ value: m, label: tr(`m.github.${m}`), disabled: busy }))}
                  />
                  <Text variant="caption" tone="subtle">{tr(`links.merge.hint.${method}`)}</Text>
                </View>
              )
            : null}
          <ConfirmBox
            title={mergeQuestion(item, method)}
            message={mergeWarning(item)}
            keepLabel={tr('common.actions.cancel')}
            actionLabel={tr(`links.merge.action.${method}`)}
            danger={false}
            busy={busy}
            onKeep={() => setAsking(false)}
            onConfirm={() => void merge()}
          />
        </View>
      </Sheet>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  root: { gap: space[3] },
  sheet: { gap: space[4] },
  methods: { gap: space[2] },
}))
