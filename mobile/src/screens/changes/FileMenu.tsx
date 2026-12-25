import { useEffect, useState } from 'react'
import { GitCompareArrows, Minus, Plus, Trash2, Undo2 } from 'lucide-react-native'
import { useT } from '@/i18n'
import { splitPath } from '@/chat/ChangeRow'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { useTheme } from '@/theme'
import { haptic, icon, ListRow, ListSection, Sheet } from '@/ui'
import { changes } from '.'
import { isNested, type Row } from './rows'

/**
 * What can be done with one side of a file (the desktop's menu of a row): from holding its row, and from its diff.
 * Discarding asks first, in place of the rows.
 */
export function FileMenu({ path, row, visible, onClose, onDiff, onDone }: {
  path: string
  /** Kept by the caller while the sheet slides away. */
  row: Row | null
  visible: boolean
  onClose: () => void
  onDiff?: () => void
  /** This side of the file is gone: git did what was asked. */
  onDone?: () => void
}) {
  const t = useTheme()
  const tr = useT()
  const [asking, setAsking] = useState(false)
  useEffect(() => { if (visible) setAsking(false) }, [visible, row])
  if (!row) return null
  const { name } = splitPath(row.path)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const isNew = row.kind === 'untracked'
  const act = (kind: 'stage' | 'unstage' | 'discard') => {
    onClose()
    void changes.mark(path, kind, [row.path]).then((ok) => { if (ok) onDone?.() })
  }
  return (
    <Sheet visible={visible} onClose={onClose} title={name}>
      {asking
        ? (
            <ConfirmBox
              title={tr(isNew ? 'git.row.delete' : 'git.row.discard', { name })}
              message={`${isNew ? tr('git.panel.newFilesDeleted', undefined, 1) : tr(row.partly ? 'm.gitChanges.toStaged' : 'm.gitChanges.toCommit')} ${tr('git.panel.cantUndo')}`}
              keepLabel={tr('git.row.keep')}
              actionLabel={tr(isNew ? 'git.row.deleteFile' : 'git.discard')}
              onKeep={() => setAsking(false)}
              onConfirm={() => act('discard')}
            />
          )
        : (
            <ListSection>
              {onDiff ? <ListRow title={tr('git.panel.openDiff')} leading={<GitCompareArrows {...gray} />} onPress={() => { onClose(); onDiff() }} /> : null}
              {row.side === 'staged'
                ? <ListRow title={tr('git.unstage')} leading={<Minus {...gray} />} accessory="none" onPress={() => act('unstage')} />
                : (
                    <ListRow
                      title={tr('git.stage')}
                      leading={<Plus {...gray} />}
                      accessory="none"
                      onPress={() => act('stage')}
                    />
                  )}
              {row.side === 'changes' && !isNested(row.path)
                ? <ListRow title={tr(isNew ? 'git.row.deleteFile' : 'git.panel.discardItem')} destructive leading={isNew ? <Trash2 {...gray} /> : <Undo2 {...gray} />} accessory="none" onPress={() => { haptic('warning'); setAsking(true) }} />
                : null}
            </ListSection>
          )}
    </Sheet>
  )
}
