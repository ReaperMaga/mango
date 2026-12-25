import type { Area } from './area'

/** Changes, branches, worktrees and history. */
export const git = {
  title: ['Branches', 'Branches', 'Ветки'],
  branch: ['Branch', 'Branch', 'Ветка'],
  remoteBranch: ['Remote branch', 'Remote-Branch', 'Удалённая ветка'],
  history: ['History', 'Verlauf', 'История'],
  switchAndPull: ['Switch and pull', 'Wechseln und pullen', 'Перейти и сделать pull'],
  detached: ['Detached', 'Losgelöst', 'Без ветки'],
  confirmRemoveWorktree: ['Remove this worktree and its files?', 'Diesen Worktree mit seinen Dateien entfernen?', 'Удалить этот worktree вместе с файлами?'],
  removeWorktreeNote: ['{path} is deleted. Git keeps the branch.', '{path} wird gelöscht. Der Branch bleibt erhalten.', 'Папка {path} будет удалена. Ветка сохранится.'],
  folderBusy: ['A chat is still working in this folder. Try again when it is done.', 'In diesem Ordner arbeitet noch ein Chat. Versuche es erneut, wenn er fertig ist.', 'В этой папке ещё работает чат. Повторите, когда он закончит.'],
  /** Why an action of a branch can't run now. */
  noBranch: ['Not on a branch: check one out first', 'Auf keinem Branch: checke zuerst einen aus', 'Вы не на ветке: сначала перейдите на неё'],
  noRemote: ['This repository has no remote', 'Dieses Repository hat kein Remote', 'Удалённый репозиторий не настроен'],
  finishFirst: ['Finish or abort what is in progress first', 'Schließe erst ab, was gerade läuft, oder brich es ab', 'Сначала завершите или прервите то, что начато'],
  couldNotReadBranches: ['Could not read the branches', 'Die Branches konnten nicht gelesen werden', 'Не удалось прочитать ветки'],
  sideTaken: ['Taken. Now mark the file resolved.', 'Übernommen. Markiere die Datei jetzt als gelöst.', 'Принято. Теперь отметьте файл решённым.'],
} satisfies Area
