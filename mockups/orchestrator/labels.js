// Only the shared controls use Mango translation keys here.
const labels = {
  'common.actions.close': 'Close', 'common.actions.clear': 'Clear',
  'shell.status.running': 'Working', 'shell.status.done': 'Landed',
  'shell.status.idle': 'Idle', 'shell.status.waiting': 'Needs you',
  'shell.status.queued': 'Queued'
}
export const useI18n = () => ({ t: key => labels[key] ?? key })
