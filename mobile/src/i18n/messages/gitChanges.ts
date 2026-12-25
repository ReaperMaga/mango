import type { Area } from './area'

/** Changes: the staged and unstaged files, the commit, and what git refused. What `src/remote/gitBatch/changes.ts` says takes its English from here. */
export const gitChanges = {
  staged: ['Staged', 'Gestagt', 'В индексе'],
  conflicts: ['Conflicts', 'Konflikte', 'Конфликты'],
  menu: ['Stage or discard everything', 'Alles stagen oder verwerfen', 'Добавить в индекс или отменить всё'],
  clearFilter: ['Clear the filter first', 'Zuerst den Filter löschen', 'Сначала сбросьте фильтр'],
  toCommit: ['The file goes back to the last commit.', 'Die Datei geht auf den letzten Commit zurück.', 'Файл вернётся к последнему коммиту.'],
  toStaged: ['The file goes back to what is staged.', 'Die Datei geht auf den gestagten Stand zurück.', 'Файл вернётся к версии из индекса.'],
  opensConflict: ['Shows what can be done with the conflict', 'Zeigt, was sich mit dem Konflikt machen lässt', 'Показывает, что можно сделать с конфликтом'],
  counts: ['{ahead} to push, {behind} to pull', '{ahead} zu pushen, {behind} zu pullen', 'Отправить: {ahead}, получить: {behind}'],
  added: ['{n} line added | {n} lines added', '{n} Zeile hinzugefügt | {n} Zeilen hinzugefügt', 'Добавлена {n} строка | Добавлено {n} строки | Добавлено {n} строк'],
  removed: ['{n} line removed | {n} lines removed', '{n} Zeile entfernt | {n} Zeilen entfernt', 'Удалена {n} строка | Удалено {n} строки | Удалено {n} строк'],
  waiting: ['{n} commit is waiting to be pushed. | {n} commits are waiting to be pushed.', '{n} Commit ist noch nicht gepusht. | {n} Commits sind noch nicht gepusht.', '{n} коммит ещё не отправлен. | {n} коммита ещё не отправлены. | {n} коммитов ещё не отправлены.'],
  clean: ['Every file is as in the last commit.', 'Alle Dateien sind wie im letzten Commit.', 'Все файлы такие же, как в последнем коммите.'],
  pushed: ['Pushed {n} commit to {upstream}. | Pushed {n} commits to {upstream}.', '{n} Commit nach {upstream} gepusht. | {n} Commits nach {upstream} gepusht.', '{n} коммит отправлен в {upstream}. | {n} коммита отправлены в {upstream}. | {n} коммитов отправлены в {upstream}.'],
  published: ['Published {branch}.', '{branch} veröffentlicht.', 'Ветка {branch} опубликована.'],
  notPushed: ['{done}, but not pushed', '{done}, aber nicht gepusht', '{done}, но не отправлен'],
  openPull: ['Open a pull request', 'Pull Request öffnen', 'Открыть pull request'],
  openMerge: ['Open a merge request', 'Merge Request öffnen', 'Открыть merge request'],
  openPullHint: ['Pushes {branch} and opens a pull request into the default branch, or finds the one already open.', 'Pusht {branch} und öffnet einen Pull Request in den Standardbranch oder findet den schon offenen.', 'Отправит {branch} и откроет pull request в основную ветку или найдёт уже открытый.'],
  openMergeHint: ['Pushes {branch} and opens a merge request into the default branch, or finds the one already open.', 'Pusht {branch} und öffnet einen Merge Request in den Standardbranch oder findet den schon offenen.', 'Отправит {branch} и откроет merge request в основную ветку или найдёт уже открытый.'],
  /** Why it can't be opened, beside the desktop's own reasons. */
  onBase: ['This is {base}, the branch it would go into', 'Das ist {base}, also schon der Zielbranch', 'Это {base}, то есть сама целевая ветка'],
  requestOpen: ['{noun} {number} is open: {title}', '{noun} {number} ist offen: {title}', '{noun} {number} открыт: {title}'],
  linkedChat: ['It is linked to this chat.', 'Er ist mit diesem Chat verknüpft.', 'Он связан с этим чатом.'],
  linkedChats: ['It is linked to the chats working here.', 'Er ist mit den Chats verknüpft, die hier arbeiten.', 'Он связан с чатами, которые работают здесь.'],
  showIt: ['Show it', 'Anzeigen', 'Показать'],

  /* Refusals, in the desktop's words. */
  tooMany: ['There are too many changes to read at once. Open this folder on a computer.', 'Es sind zu viele Änderungen, um sie auf einmal zu lesen. Öffne diesen Ordner am Computer.', 'Изменений слишком много, чтобы прочитать их сразу. Откройте эту папку на компьютере.'],
  nothingStaged: ['Nothing is staged. Stage the changes you want in this commit first.', 'Nichts ist gestagt. Stage zuerst die Änderungen für diesen Commit.', 'В индексе ничего нет. Сначала добавьте в него изменения для этого коммита.'],
  conflictsLeft: [
    '{n} file still has merge conflicts. Resolve and stage it before committing. | {n} files still have merge conflicts. Resolve and stage them before committing.',
    '{n} Datei hat noch Merge-Konflikte. Löse und stage sie vor dem Commit. | {n} Dateien haben noch Merge-Konflikte. Löse und stage sie vor dem Commit.',
    'В {n} файле остались конфликты слияния. Решите их и добавьте файл в индекс перед коммитом. | В {n} файлах остались конфликты слияния. Решите их и добавьте файлы в индекс перед коммитом. | В {n} файлах остались конфликты слияния. Решите их и добавьте файлы в индекс перед коммитом.',
  ],
  whoAreYou: [
    'Git doesn\'t know who you are yet. Set your name and email in the environment\'s terminal, then commit again:\n  git config --global user.name "Your Name"\n  git config --global user.email you{\'@\'}example.com',
    'Git weiß noch nicht, wer du bist. Lege Name und E-Mail im Terminal der Umgebung fest und committe dann erneut:\n  git config --global user.name "Dein Name"\n  git config --global user.email du{\'@\'}example.com',
    'Git ещё не знает, кто вы. Укажите имя и почту в терминале окружения и повторите коммит:\n  git config --global user.name "Ваше имя"\n  git config --global user.email you{\'@\'}example.com',
  ],
  inConflict: [
    '{path} has merge conflicts. Resolve them, or abort the merge, instead of discarding.',
    '{path} hat Merge-Konflikte. Löse sie oder brich den Merge ab, statt zu verwerfen.',
    'В {path} есть конфликты слияния. Решите их или прервите слияние вместо отмены изменений.',
  ],
  nestedRepo: [
    '{path} is a folder with its own repository; delete it yourself if you mean to',
    '{path} ist ein Ordner mit eigenem Repository. Lösche ihn selbst, wenn du das willst.',
    '{path} — папка с собственным репозиторием. Удалите её сами, если это нужно.',
  ],
} satisfies Area
