import { useState } from 'react'
import { View } from 'react-native'
import type { RunChanges } from '~/types/orchestration'
import { baseName } from '~/utils/paths'
import { redactCredentials } from '~/utils/runRedaction'
import { ChatDiff } from '@/chat/ChatDiff'
import { useT } from '@/i18n'
import { space } from '@/theme'
import { ListRow, ListSection, Sheet, Text } from '@/ui'
import { fileRows, type FileRow } from './facts'
import { Count } from './parts'

const MAX = 12
const TONE = { A: 'done', D: 'error', M: 'running' } as const

/** The files a step or a phase changed (the desktop's `OrchestratorFiles.vue`): each opens the diff saved with the run. */
export function Files({ changes }: { changes: RunChanges | undefined }) {
  const t = useT()
  const [all, setAll] = useState(false)
  const [shown, setShown] = useState<FileRow | null>(null)
  const files = fileRows(changes)
  if (!files.length) return null
  return (
    <ListSection title={t('runUI.changes')} aside={<Count>{files.length}</Count>}>
      {(all ? files : files.slice(0, MAX)).map(f => (
        <ListRow
          key={f.path}
          title={redactCredentials(f.name)}
          titleLines={0}
          mono
          subtitle={redactCredentials(f.folder) || undefined}
          subtitleMono
          subtitleLines={0}
          detail={f.kind}
          detailTone={TONE[f.kind]}
          accessibilityHint={t('m.runStep.openDiff')}
          onPress={() => setShown(f)}
        />
      ))}
      {!all && files.length > MAX ? <ListRow title={t('orchestrator.overview.showAll', { n: files.length })} accessory="none" onPress={() => setAll(true)} /> : null}
      <DiffSheet path={shown?.path ?? null} parts={shown ? [{ patch: shown.patch }] : []} onClose={() => setShown(null)} />
    </ListSection>
  )
}

/** A file's diff, as it was saved with the run. `parts`: more than one where several phases changed it, each under its name. */
export function DiffSheet({ path, parts, onClose }: { path: string | null; parts: readonly { title?: string; patch: string }[]; onClose: () => void }) {
  const t = useT()
  return (
    <Sheet visible={path !== null} title={path === null ? '' : redactCredentials(baseName(path))} onClose={onClose}>
      {path === null
        ? null
        : (
            <View style={{ gap: space[3] }}>
              <Text variant="mono" tone="subtle" selectable>{redactCredentials(path)}</Text>
              {parts.map(({ title, patch }, i) => (
                <View key={i} style={{ gap: space[1] }}>
                  {title && parts.length > 1 ? <Text variant="label" accessibilityRole="header">{title}</Text> : null}
                  {patch ? <ChatDiff text={redactCredentials(patch)} /> : <Text variant="bodySm" tone="muted">{t('runUI.unavailableFile')}</Text>}
                </View>
              ))}
            </View>
          )}
    </Sheet>
  )
}
