import { ref } from 'vue'
import { on } from '~/composables/useBackend'

/**
 * What git says while a plugin repository is read (`plugins://progress`): the last few lines, a counting
 * line rewritten in place. `follow` reads one job's lines and gives the way to stop.
 */
export function useGitProgress() {
  const lines = ref<string[]>([])
  async function follow(jobId: string, current: () => boolean) {
    lines.value = []
    return on('plugins://progress', (e) => {
      const line = e.line.trim()
      if (e.jobId !== jobId || !current() || !line) return
      const head = line.replace(/[\d(].*$/, '')
      const last = lines.value.at(-1)
      lines.value = last && head && last.startsWith(head) ? [...lines.value.slice(0, -1), line] : [...lines.value.slice(-5), line]
    })
  }
  return { lines, follow }
}
