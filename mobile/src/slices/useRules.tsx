import { useCallback, useEffect, useState } from 'react'
import { LIMITS } from '~/slices/contract'
import { readRules, writeRules } from '~/utils/reviewRules'
import { useT } from '@/i18n'
import { questionText } from '@/run/problem'
import { messageOf } from '@/screens/names'
import { Banner, Button, Status, TextField } from '@/ui'
import { setSlicePage, slicePage, useSlicePage } from './page'
import { isChanged, loadRules, saveRules } from './reviewRules'

/**
 * The project's review rules in a sheet: one box with a rule on each line, saved from the sheet's head, where the keyboard
 * never covers it. What is written and not saved is there again when the sheet is opened once more, from whichever page.
 */
export function useRules({ path, open, close }: { path: string; open: boolean; close: () => void }) {
  const t = useT()
  const { rules } = useSlicePage(path)
  const [doing, setDoing] = useState<'reading' | 'saving' | null>(null)
  const [error, setError] = useState('')
  const [moved, setMoved] = useState(false)

  const read = useCallback(async () => {
    setDoing('reading')
    setError('')
    setMoved(false)
    try {
      const now = await loadRules(path, () => slicePage(path).rules)
      setSlicePage(path, { rules: now.rules })
      setMoved(now.moved)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setDoing(null)
    }
  }, [path])
  useEffect(() => { if (open) void read() }, [open, read])

  const save = async () => {
    if (!rules) return
    setDoing('saving')
    setError('')
    try {
      const now = await saveRules(path, rules)
      setMoved(!now.saved)
      setSlicePage(path, { rules: now.rules })
      if (now.saved) close()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setDoing(null)
    }
  }

  const changed = !!rules && isChanged(rules)
  const long = !!rules && writeRules(rules.file, rules.text).length > LIMITS.rules
  return {
    action: rules ? <Button size="sm" variant="primary" label={t('slices.rules.save')} loading={doing === 'saving'} disabled={!changed || !!doing} onPress={() => { void save() }} /> : null,
    body: (
      <>
        {moved ? <Banner message={t('slices.rules.changed')} onDismiss={() => setMoved(false)} /> : null}
        {error ? <Banner tone="error" message={questionText(error, t)} action={rules ? undefined : <Button size="sm" label={t('common.actions.retry')} onPress={() => { void read() }} />} onDismiss={rules ? () => setError('') : undefined} /> : null}
        {rules
          ? (
              <TextField
                label={t(readRules(rules.file).list ? 'slices.rules.says' : 'slices.rules.saysFile')}
                hint={long ? t('slices.rules.long', { n: LIMITS.rules }) : undefined}
                value={rules.text}
                onChangeText={text => setSlicePage(path, { rules: { ...rules, text } })}
                placeholder={t('slices.rules.example')}
                editable={doing !== 'saving'}
                multiline
                tall
              />
            )
          : error ? null : <Status label={t('common.actions.loading')} tone="busy" />}
      </>
    ),
  }
}
