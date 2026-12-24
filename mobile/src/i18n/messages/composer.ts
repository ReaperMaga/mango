import type { Area } from './area'

/** Writing a message: attachments, replies, asking another agent. */
export const composer = {
  replying: ['Replying · Tap to cancel', 'Antwort · Zum Abbrechen tippen', 'Ответ · Нажмите для отмены'],
  photoLibrary: ['Photo Library', 'Fotomediathek', 'Медиатека'],
  takePhoto: ['Take Photo', 'Foto aufnehmen', 'Сделать фото'],
  chooseFile: ['Choose File', 'Datei auswählen', 'Выбрать файл'],
  noAgents: ['No agents installed', 'Keine Agenten installiert', 'Агенты не установлены'],
} satisfies Area
