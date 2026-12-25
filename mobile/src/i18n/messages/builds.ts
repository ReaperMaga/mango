import type { Area } from './area'

/** Workflow runs, releases and their files, on the Actions and Releases screens. */
export const builds = {
  runsFailed: ['Could not read the runs', 'Die Läufe konnten nicht gelesen werden', 'Не удалось прочитать запуски'],
  releasesFailed: ['Could not read the releases', 'Die Releases konnten nicht gelesen werden', 'Не удалось прочитать релизы'],
  runFailed: ['Could not read the run', 'Der Lauf konnte nicht gelesen werden', 'Не удалось прочитать запуск'],
  branchFailed: ['Could not read the current branch', 'Der aktuelle Branch konnte nicht gelesen werden', 'Не удалось определить текущую ветку'],

  /** The questions before something changes on GitHub or GitLab. */
  cancelBody: [
    'It stops on {site}. Jobs that have finished stay as they are.',
    'Die Ausführung auf {site} wird gestoppt. Fertige Jobs bleiben, wie sie sind.',
    'Выполнение на {site} остановится. Завершённые задания не изменятся.',
  ],
  keepRunning: ['Keep it running', 'Weiterlaufen lassen', 'Не останавливать'],
  rerunAll: ['Re-run all jobs', 'Alle Jobs erneut ausführen', 'Перезапустить все задания'],
  rerunFailedAsk: ['Run the failed jobs again?', 'Fehlgeschlagene Jobs erneut ausführen?', 'Запустить задания со сбоем ещё раз?'],
  rerunAskGithub: ['Run every job again?', 'Alle Jobs erneut ausführen?', 'Запустить все задания ещё раз?'],
  rerunBodyGithub: [
    'The whole run starts again on {site}, with the jobs that passed.',
    'Der ganze Lauf startet auf {site} neu, auch die bestandenen Jobs.',
    'Весь запуск начнётся на {site} заново, включая успешные задания.',
  ],
  rerunAskGitlab: ['Run the pipeline again?', 'Pipeline erneut ausführen?', 'Запустить пайплайн ещё раз?'],
  rerunBodyGitlab: [
    'A new pipeline for {ref} starts on {site}.',
    'Auf {site} startet eine neue Pipeline für {ref}.',
    'На {site} начнётся новый пайплайн для {ref}.',
  ],

  noReleases: ['No releases yet', 'Noch keine Releases', 'Релизов пока нет'],
  noRunGithub: ['No workflow ran for this tag.', 'Für diesen Tag lief kein Workflow.', 'Для этого тега workflow не запускался.'],
  noRunGitlab: ['No pipeline ran for this tag.', 'Für diesen Tag lief keine Pipeline.', 'Для этого тега пайплайн не запускался.'],
  gone: ['Not in the list any more', 'Nicht mehr in der Liste', 'Этого больше нет в списке'],
  goneBody: [
    'The release was deleted on {site}, or its build ended without one.',
    'Das Release wurde auf {site} gelöscht, oder sein Build endete ohne Release.',
    'Релиз удалён на {site}, или его сборка завершилась без релиза.',
  ],
  from: ['Made from', 'Erstellt aus', 'Создан из'],
  opensFile: ['Downloads it in your browser', 'Lädt sie im Browser herunter', 'Скачивает файл в браузере'],
} satisfies Area
