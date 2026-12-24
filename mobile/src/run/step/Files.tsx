import { useState } from 'react'
import type { RunChanges } from '~/types/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import { ChatDiff } from '@/chat/ChatDiff'
import { useT } from '@/i18n'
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
      <Sheet visible={!!shown} title={shown ? redactCredentials(shown.name) : ''} onClose={() => setShown(null)}>
        {shown
          ? (
              <>
                <Text variant="mono" tone="subtle" selectable>{redactCredentials(shown.path)}</Text>
                {shown.patch ? <ChatDiff text={redactCredentials(shown.patch)} /> : <Text variant="bodySm" tone="muted">{t('runUI.unavailableFile')}</Text>}
              </>
            )
          : null}
      </Sheet>
    </ListSection>
  )
}
