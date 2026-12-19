import { inInstance, validInstance } from './shell'
import type { Env } from './types'

export const components = { node: 'Node.js', java: 'Java', gh: 'GitHub CLI', glab: 'GitLab CLI' }
export type ComponentId = keyof typeof components

export function componentCommand(env: Env, instance: string, id: ComponentId, scripts: Record<string, string>) {
  if (!env.server || env.joined) throw new Error('Only the server owner can install components.')
  validInstance(instance)
  const script = scripts[id]
  if (!Object.hasOwn(components, id) || !script) throw new Error('Unsupported component')
  return inInstance(env, instance, 'batch', ['bash', '-c', script])
}
