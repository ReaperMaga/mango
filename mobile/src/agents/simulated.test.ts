import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentAdapter, AgentEvent, PermissionMode } from '~/agents/types'
import type { AgentId } from '~/types/chat'
import { claudeAdapter } from '~/agents/claude'
import { codexAdapter } from '~/agents/codex'
import { opencodeAdapter } from '~/agents/opencode'
import { handoffPrompt, handoffHistory } from '~/utils/handoff'
import { yesNoQuestion } from '~/utils/yesNo'
import { simulatedSpawn } from '@/agents/simulated'

const PROJECT = 'env://h1/dev/home/agent/shop'

interface Drive { allow?: boolean; interruptAfter?: AgentEvent['type']; steer?: string; prompt?: string; answers?: string[][] | null }

/** Run one turn of the real adapter against the simulated CLI; resolves with every event, turn-end last. */
function drive(adapter: AgentAdapter, agent: AgentId, mode: PermissionMode, opts: Drive = {}): Promise<AgentEvent[]> {
  return new Promise((resolve, reject) => {
    const events: AgentEvent[] = []
    const guard = setTimeout(() => reject(new Error(`no turn-end; got ${events.map(e => e.type).join(', ')}`)), 8000)
    let interrupted = false
    let steered = false
    const run = adapter.run({
      cwd: '/home/agent/shop',
      remote: true,
      prompt: opts.prompt ?? 'Fix the greeting',
      images: [],
      readDirs: [],
      model: 'default',
      mode,
      effort: null,
      sessionId: null,
      spawn: simulatedSpawn(agent, PROJECT, { pace: 0 }),
      emit(e) {
        events.push(e)
        if (e.type === 'approval' && !opts.interruptAfter) setTimeout(() => run.respondApproval(e.id, opts.allow ?? true), 0)
        if (e.type === 'question' && !opts.interruptAfter) setTimeout(() => run.answerQuestion?.(e.id, opts.answers ?? null), 0)
        if (opts.interruptAfter === e.type && !interrupted) { interrupted = true; setTimeout(() => run.interrupt(), 0) }
        if (opts.steer && !steered && e.type === 'tool-end') { steered = true; void run.steer?.({ prompt: opts.steer, images: [], readDirs: [] }) }
        if (e.type === 'turn-end') {
          clearTimeout(guard)
          // Anything after turn-end would be a bug: give it a moment to show up.
          setTimeout(() => resolve(events), 20)
        }
      },
    })
  })
}

const text = (events: AgentEvent[]) =>
  events.map(e => (e.type === 'text-delta' ? e.text : e.type === 'text' ? `|${e.text}|` : '')).join('')

for (const [agent, adapter] of [['claude', claudeAdapter], ['codex', codexAdapter]] as const) {
  describe(`simulated ${agent}`, () => {
    it('answers in ask mode: streamed text, a read, an approved edit with a diff, one turn-end', async () => {
      const events = await drive(adapter, agent, 'ask')
      const ends = events.filter(e => e.type === 'turn-end')
      expect(ends).toEqual([{ type: 'turn-end', status: 'done' }])
      expect(events[events.length - 1]!.type).toBe('turn-end')
      expect(events.some(e => e.type === 'session')).toBe(true)
      expect(text(events)).toContain('Simulated')
      expect(events.some(e => e.type === 'thinking-delta')).toBe(true)
      const starts = events.filter(e => e.type === 'tool-start')
      expect(starts.map(e => e.tool)).toEqual(['read', 'edit'])
      // Claude Code streams a tool's input, so its row may start without a target and get it in an update.
      const target = (id: string) => events.reduce((t, e) => ((e.type === 'tool-start' || e.type === 'tool-update') && e.id === id && e.target ? e.target : t), '')
      expect(target(starts[0]!.id)).toBe('README.md')
      expect(target(starts[1]!.id)).toBe('src/index.ts')
      expect(events.filter(e => e.type === 'approval')).toHaveLength(1)
      const editEnd = events.find(e => e.type === 'tool-end' && e.id === starts[1]!.id)
      expect(editEnd).toMatchObject({ status: 'ok' })
      const diff = events.flatMap(e => ((e.type === 'tool-update' || e.type === 'tool-end') && e.id === starts[1]!.id ? e.diff ?? [] : []))
      expect(diff).toContainEqual({ kind: 'add', text: 'const greeting = \'Hello from Mango\'' })
      expect(diff).toContainEqual({ kind: 'del', text: 'const greeting = \'Hello\'' })
    })

    it('asks nothing in auto mode', async () => {
      const events = await drive(adapter, agent, 'auto')
      expect(events.some(e => e.type === 'approval')).toBe(false)
      expect(events.filter(e => e.type === 'tool-start')).toHaveLength(2)
      expect(events[events.length - 1]).toEqual({ type: 'turn-end', status: 'done' })
    })

    it('edits nothing in plan mode', async () => {
      const events = await drive(adapter, agent, 'plan')
      expect(events.filter(e => e.type === 'tool-start').map(e => e.tool)).toEqual(['read'])
      expect(text(events)).toContain('Plan mode')
      expect(events[events.length - 1]).toEqual({ type: 'turn-end', status: 'done' })
    })

    it('reports a denied edit', async () => {
      const events = await drive(adapter, agent, 'ask', { allow: false })
      const edit = events.find(e => e.type === 'tool-start' && e.tool === 'edit')!
      expect(events.find(e => e.type === 'tool-end' && e.id === (edit as { id: string }).id)).toMatchObject({ status: 'error' })
      expect(text(events)).toContain('declined')
      expect(events[events.length - 1]).toEqual({ type: 'turn-end', status: 'done' })
    })

    it('stops when interrupted', async () => {
      const events = await drive(adapter, agent, 'ask', { interruptAfter: 'approval' })
      expect(events.filter(e => e.type === 'turn-end')).toEqual([{ type: 'turn-end', status: 'stopped' }])
      expect(events.some(e => e.type === 'approval-cancelled')).toBe(true)
    })

    it('takes a message steered in mid-turn', async () => {
      const events = await drive(adapter, agent, 'auto', { steer: 'and say hi' })
      expect(text(events)).toContain('and say hi')
      expect(events[events.length - 1]).toEqual({ type: 'turn-end', status: 'done' })
    })
  })
}

describe('simulated claude: background commands', () => {
  afterEach(() => { vi.useRealTimers() })

  /** Run both commands and the follow-up on one clock, with a distinct tick after the last task ends. */
  async function driveBackground(onTaskStart?: (run: ReturnType<AgentAdapter['run']>, id: string) => void) {
    vi.useFakeTimers()
    const events: AgentEvent[] = []
    const outputs: (string | null)[] = []
    const run = claudeAdapter.run({
      cwd: '/home/agent/shop', remote: true, prompt: 'Run the tests in the background', images: [], readDirs: [],
      model: 'default', mode: 'auto', effort: null, sessionId: null,
      spawn: simulatedSpawn('claude', PROJECT, { pace: 1 }),
      emit(e) {
        events.push(e)
        if (e.type === 'task-start') {
          void run.taskOutput?.(e.id).then(o => outputs.push(o))
          onTaskStart?.(run, e.id)
        }
      },
    })
    // The longer command takes 700 ms. The follow-up must finish before the adapter's 5 s grace timer.
    await vi.advanceTimersByTimeAsync(2000)
    return { events, outputs }
  }

  it('keeps the run open for them, reads their output, then answers them', async () => {
    const { events, outputs } = await driveBackground()
    const types = events.map(e => e.type)
    expect(events.filter(e => e.type === 'task-start').map(e => (e as { title: string }).title)).toEqual(['Run the test suite', 'Build for production'])
    expect(types).toContain('answered')
    expect(types.indexOf('answered')).toBeLessThan(types.indexOf('task-end'))
    expect(events.filter(e => e.type === 'task-end').map(e => (e as { status: string }).status)).toEqual(['done', 'done'])
    expect(types).toContain('resume')
    expect(events.filter(e => e.type === 'turn-end')).toEqual([{ type: 'turn-end', status: 'done' }])
    expect(outputs).toHaveLength(2)
    expect(outputs.every(o => typeof o === 'string' && o.length > 0)).toBe(true)
  })

  it('stops one when asked', async () => {
    const { events } = await driveBackground((run, id) => { if (id === 'sim_task_build') setTimeout(() => run.stopTask?.(id), 0) })
    const ends = events.filter(e => e.type === 'task-end') as Extract<AgentEvent, { type: 'task-end' }>[]
    expect(ends.find(e => e.id === 'sim_task_build')?.status).toBe('stopped')
    expect(events[events.length - 1]).toEqual({ type: 'turn-end', status: 'done' })
  })
})

describe('context window', () => {
  it('fills with each turn and ends every turn with a full reading (Claude Code)', async () => {
    const events = await drive(claudeAdapter, 'claude', 'auto')
    const readings = events.filter(e => e.type === 'context')
    expect(readings.length).toBeGreaterThan(1)
    const last = readings.at(-1)!
    expect(last.usage.max).toBe(200_000)
    expect(last.usage.parts?.map(p => p.id)).toContain('messages')
    // The full reading comes right before the end.
    expect(events.at(-2)).toBe(last)
  })

  it('reports the window with each Codex turn', async () => {
    const events = await drive(codexAdapter, 'codex', 'auto')
    const reading = events.find(e => e.type === 'context')
    expect(reading?.usage.max).toBe(258_400)
  })

  it('reads a resumed conversation without a turn (Claude Code only)', async () => {
    const usage = await claudeAdapter.readContext!(simulatedSpawn('claude', PROJECT, { pace: 0 }), 'sim-resumed', 'default')
    expect(usage.max).toBe(200_000)
    expect(usage.used).toBeGreaterThan(0)
    expect(codexAdapter.readContext).toBeUndefined()
  })
})

describe('simulated OpenCode', () => {
  it('runs a turn through the real adapter, with a session and a reply', async () => {
    const events = await drive(opencodeAdapter, 'opencode', 'ask')
    expect(events.map(e => e.type)).toContain('session')
    expect(events.some(e => e.type === 'text-delta')).toBe(true)
    expect(events.at(-1)).toMatchObject({ type: 'turn-end', status: 'done' })
  })
})

describe('states a message can ask for', () => {
  const all = [['claude', claudeAdapter], ['codex', codexAdapter], ['opencode', opencodeAdapter]] as const
  /** The streamed text only (without the whole blocks that repeat it). */
  const streamed = (events: AgentEvent[]) => events.map(e => (e.type === 'text-delta' ? e.text : '')).join('')

  for (const [agent, adapter] of all) {
    it(`${agent}: writes a handoff under its headings, without tools`, async () => {
      // A handoff's instructions may come behind what the chat carries along.
      for (const prompt of [handoffPrompt('/handoff')!, `${handoffHistory('Old', '## Goal')}\n\n${handoffPrompt('/handoff')}`]) {
        const events = await drive(adapter, agent, 'ask', { prompt })
        expect(streamed(events).match(/^## .+$/gm)).toEqual(['## Goal', '## State', '## Decisions', '## Next', '## Files'])
        expect(events.some(e => e.type === 'tool-start' || e.type === 'approval')).toBe(false)
        expect(events.at(-1)).toEqual({ type: 'turn-end', status: 'done' })
      }
    })

    it(`${agent}: ends in a yes/no question, and gives a long reply`, async () => {
      const asked = streamed(await drive(adapter, agent, 'auto', { prompt: 'Ask me yes or no' }))
      expect(asked).toMatch(/\n\nShould I run the tests\?$/)
      expect(yesNoQuestion(asked)?.language).toBe('en')
      const long = streamed(await drive(adapter, agent, 'auto', { prompt: 'A long one' }))
      for (const part of [/^## /m, /^- /m, /^\| --- /m, /^```ts$/m]) expect(long).toMatch(part)
    })
  }

  it('claude: asks one question with two options and goes on with the answer', async () => {
    const events = await drive(claudeAdapter, 'claude', 'plan', { prompt: 'Ask me a question', answers: [['Welcome back']] })
    const asked = events.filter(e => e.type === 'question')
    expect(asked).toHaveLength(1)
    expect(asked[0]!.questions).toHaveLength(1)
    expect(asked[0]!.questions[0]!.options.map(o => o.label)).toEqual(['Hello from Mango', 'Welcome back'])
    expect(streamed(events)).toContain('You picked “Welcome back”.')
    expect(events.at(-1)).toEqual({ type: 'turn-end', status: 'done' })
  })

  it('claude: goes on when the question is dismissed, and stops while it is open', async () => {
    const dismissed = await drive(claudeAdapter, 'claude', 'plan', { prompt: 'Ask me a question', answers: null })
    expect(streamed(dismissed)).toContain('You left the question open.')
    const stopped = await drive(claudeAdapter, 'claude', 'plan', { prompt: 'Ask me a question', interruptAfter: 'question' })
    expect(stopped.at(-1)).toEqual({ type: 'turn-end', status: 'stopped' })
  })

  it('reads only what the person wrote now, not the title or conversation ahead of it', async () => {
    const events = await drive(claudeAdapter, 'claude', 'plan', { prompt: `${handoffHistory('A long question', 'yes or no')}\n\nGo on` })
    expect(events.some(e => e.type === 'question')).toBe(false)
    expect(streamed(events)).not.toContain('Should I run')
    expect(streamed(events)).not.toContain('## What changed')
  })
})
