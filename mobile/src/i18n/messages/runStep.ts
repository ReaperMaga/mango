import type { Area } from './area'

/** A step's or a phase's own page. */
export const runStep = {
  title: ['Step', 'Schritt', 'Шаг'],
  gone: ['This step is no longer in the run', 'Dieser Schritt gehört nicht mehr zum Lauf', 'Этого шага больше нет в запуске'],
  goneHint: ['The lead may have changed the plan.', 'Die Leitung hat vielleicht den Plan geändert.', 'Возможно, руководитель изменил план.'],
  backToRun: ['Back to the run', 'Zurück zum Lauf', 'Назад к запуску'],
  answer: ['Answer in the run', 'Im Lauf antworten', 'Ответить в запуске'],
  commentHint: ['Starts a message to the team about this step', 'Beginnt eine Nachricht an das Team zu diesem Schritt', 'Начинает сообщение команде об этом шаге'],
  openDiff: ['Shows what changed in it', 'Zeigt, was sich darin geändert hat', 'Показывает изменения в файле'],
  delivery: ['Branch and pull request', 'Branch und Pull Request', 'Ветка и pull request'],
  merged: ['Merged', 'Gemergt', 'Слит'],
  followUp: [
    'Change the goal or tell the lead which phase to add. Then choose Resume. New turns use quota.',
    'Ändere das Ziel oder sag der Leitung, welche Phase fehlt. Wähle dann „Fortsetzen“. Neue Runden verbrauchen Kontingent.',
    'Измените цель или скажите руководителю, какой этап добавить. Затем нажмите «Продолжить». Новые ходы расходуют квоту.',
  ],
} satisfies Area
