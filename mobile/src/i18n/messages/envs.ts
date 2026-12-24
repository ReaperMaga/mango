import type { Area } from './area'

/** Environments: joining one, its page, and installing in it. */
export const envs = {
  components: ['Install or update components', 'Komponenten installieren oder aktualisieren', 'Установка и обновление компонентов'],
  confirmInstall: ['Confirm installation', 'Installation bestätigen', 'Подтвердить установку'],
  installHint: ['This installs or updates system software as root in this instance. Keep Mango open until it finishes.', 'Das installiert oder aktualisiert Systemsoftware als root in dieser Instanz. Lass Mango geöffnet, bis es fertig ist.', 'Системные программы в этом экземпляре будут установлены или обновлены от имени root. Не закрывайте Mango до завершения.'],
  ownerInstalls: ['Only the owner can install components.', 'Nur der Eigentümer kann Komponenten installieren.', 'Устанавливать компоненты может только владелец.'],
  instances: ['Instances · Hold to start or stop', 'Instanzen · Zum Starten oder Stoppen gedrückt halten', 'Экземпляры · Удерживайте для запуска или остановки'],
  confirmStop: ['Stop this instance and interrupt its running processes?', 'Diese Instanz stoppen und laufende Prozesse unterbrechen?', 'Остановить этот экземпляр и прервать его процессы?'],
  confirmStart: ['Start this instance?', 'Diese Instanz starten?', 'Запустить этот экземпляр?'],
  confirm: ['Confirm', 'Bestätigen', 'Подтвердить'],
} satisfies Area
