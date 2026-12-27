import { useState } from 'react'
import { View } from 'react-native'
import { CircleStop, KeyRound, Play, Wrench } from 'lucide-react-native'
import { useT } from '@/i18n'
import { space, useTheme } from '@/theme'
import { Banner, haptic, icon, ListRow, ListSection, Sheet } from '@/ui'
import { backend } from '@/remote'
import { components, type ComponentId } from '@/remote/components'
import { isOwner } from '@/remote/shell'
import type { Env, Instance } from '@/remote/types'
import { ConfirmBox } from './ConfirmBox'
import { LoreSignIn } from './LoreSignIn'
import { startable } from './envNext'
import { messageOf } from './names'

/** The tools a phone installs in an instance. Agents have their own page in Settings. */
const TOOLS = Object.keys(components) as ComponentId[]
const withoutDot = (e: unknown) => messageOf(e).replace(/\.$/, '')

export interface Power {
  /** The instance being started or stopped. */
  busy: string | null
  problem: string | null
  dismiss: () => void
  run: (instance: string, action: 'start' | 'stop') => void
}

/** Starting and stopping the instances of an own server. `after` reads them again, whatever came of it. */
export function usePower(env: Env | null, after: () => Promise<void>): Power {
  const tr = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (instance: string, action: 'start' | 'stop') => {
    if (!env || busy) return
    setBusy(instance)
    setProblem(null)
    try {
      await backend.power(env, instance, action)
      haptic('success')
    } catch (e) {
      setProblem(tr(`envs.instance.failed.${action}`, { error: withoutDot(e) }))
    }
    try { await after() } finally { setBusy(null) }
  }
  return { busy, problem, dismiss: () => setProblem(null), run: (instance, action) => void run(instance, action) }
}

/** The names of the tools, for the row that offers them: "Node.js, Java, GitHub, GitLab". */
function useToolNames(): string {
  const tr = useT()
  return TOOLS.map(id => tr(`envs.components.${id}.name`)).join(', ')
}

/**
 * What the owner of a server can do to one of its instances: start it, stop it, install tools in it. A question or the
 * list of tools takes the place of the rows. `tools` opens it at that list.
 */
export function InstanceMenu({ env, inst, power, tools = false, onClose }: {
  env: Env
  inst: Instance
  power: Power
  tools?: boolean
  onClose: () => void
}) {
  const t = useTheme()
  const tr = useT()
  const [step, setStep] = useState<'menu' | 'stop' | 'tools' | ComponentId>(tools ? 'tools' : 'menu')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<readonly ComponentId[]>([])
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const install = async (id: ComponentId) => {
    setBusy(true)
    setError(null)
    try {
      await backend.installComponent(env.id, inst.name, id)
      haptic('success')
      setDone(list => [...list.filter(x => x !== id), id])
      setStep('tools')
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  // An installation goes on over this phone's connection: its sheet stays until it is over.
  const close = () => { if (!busy) onClose() }

  if (step === 'stop') {
    return (
      <Sheet visible onClose={close} title={inst.name}>
        <ConfirmBox
          title={tr('m.envs.stopTitle', { name: inst.name })}
          message={tr('m.envs.stopHint')}
          keepLabel={tr('common.actions.cancel')}
          actionLabel={tr('envs.common.stop')}
          onKeep={() => setStep('menu')}
          onConfirm={() => { power.run(inst.name, 'stop'); onClose() }}
        />
      </Sheet>
    )
  }

  if (step === 'tools') {
    return (
      <Sheet visible onClose={close} title={tr('envs.kit.tools')}>
        <ListSection footer={backend.real ? undefined : tr('shell.usage.simulated')}>
          {TOOLS.map(id => (
            <ListRow
              key={id}
              title={tr(`envs.components.${id}.name`)}
              subtitle={tr(`envs.components.${id}.description`)}
              detail={done.includes(id) ? tr('envs.common.installed') : undefined}
              onPress={() => { setError(null); setStep(id) }}
            />
          ))}
        </ListSection>
      </Sheet>
    )
  }

  if (step !== 'menu') {
    const tool = tr(`envs.components.${step}.name`)
    return (
      <Sheet visible onClose={close} title={inst.name}>
        <View style={{ gap: space[4] }}>
          {error ? <Banner tone="error" title={tr('m.envs.installFailed', { tool })} message={error} /> : null}
          <ConfirmBox
            title={tr('m.envs.installTitle', { tool, name: inst.name })}
            message={tr('m.envs.installHint')}
            keepLabel={tr('common.actions.cancel')}
            actionLabel={error ? tr('common.actions.retry') : tr('common.actions.install')}
            danger={false}
            busy={busy}
            onKeep={() => setStep('tools')}
            onConfirm={() => void install(step)}
          />
        </View>
      </Sheet>
    )
  }

  return (
    <Sheet visible onClose={close} title={inst.name}>
      <ListSection>
        {startable(inst.state)
          ? (
              <ListRow
                title={tr('envs.instance.start')}
                leading={<Play {...gray} />}
                accessory="none"
                disabled={!!power.busy}
                onPress={() => { power.run(inst.name, 'start'); onClose() }}
              />
            )
          : null}
        {inst.state === 'running'
          ? (
              <>
                <ListRow title={tr('m.envs.tools')} titleLines={2} leading={<Wrench {...gray} />} onPress={() => setStep('tools')} />
                <ListRow
                  title={tr('envs.common.stop')}
                  leading={<CircleStop {...gray} />}
                  accessory="none"
                  disabled={!!power.busy}
                  onPress={() => { haptic('warning'); setStep('stop') }}
                />
              </>
            )
          : null}
      </ListSection>
    </Sheet>
  )
}

/** What can be put into an instance or signed in to there: its tools for who runs it, Lore's sign-in for everyone. */
export function ToolRows({ env, instance, onTools }: { env: Env; instance: string; onTools: () => void }) {
  const t = useTheme()
  const tr = useT()
  const names = useToolNames()
  const [lore, setLore] = useState(false)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  return (
    <>
      <ListSection title={tr('envs.kit.tools')}>
        {isOwner(env) ? <ListRow title={tr('m.envs.tools')} titleLines={2} leading={<Wrench {...gray} />} accessibilityHint={names} onPress={onTools} /> : null}
        <ListRow title={tr('m.server.loreSignIn')} leading={<KeyRound {...gray} />} onPress={() => setLore(true)} />
      </ListSection>
      {lore ? <LoreSignIn env={env} instance={instance} onClose={() => setLore(false)} /> : null}
    </>
  )
}

/** The menu has something to offer: it is up, or it can be started. */
export const hasMenu = (env: Env, inst: Instance | undefined): inst is Instance =>
  !env.joined && !!inst && (inst.state === 'running' || startable(inst.state))
