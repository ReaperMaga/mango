import type { Area } from './area'

/** Changes, branches, worktrees and history. */
export const git = {
  title: ['Branches and history', 'Branches und Verlauf', 'Ветки и история'],
  history: ['History', 'Verlauf', 'История'],
  searchHistory: ['Search last 100 commits', 'Letzte 100 Commits durchsuchen', 'Поиск по последним 100 коммитам'],
  pull: ['Pull · fast-forward only', 'Pull · nur Fast-Forward', 'Pull · только fast-forward'],
  switchAndPull: ['Switch and pull', 'Wechseln und pullen', 'Перейти и сделать pull'],
  createAndSwitch: ['Create and switch', 'Anlegen und wechseln', 'Создать и перейти'],
  detached: ['Detached', 'Losgelöst', 'Без ветки'],
  worktreesHint: ['Long press a linked worktree to remove it. Git keeps the branch.', 'Halte einen verknüpften Worktree gedrückt, um ihn zu entfernen. Der Branch bleibt erhalten.', 'Удерживайте связанный worktree, чтобы удалить его. Ветка сохранится.'],
  confirmRemoveWorktree: ['Remove this worktree and its files?', 'Diesen Worktree mit seinen Dateien entfernen?', 'Удалить этот worktree вместе с файлами?'],
} satisfies Area
