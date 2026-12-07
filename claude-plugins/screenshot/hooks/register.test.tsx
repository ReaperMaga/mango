import { expect, test } from 'claude-code/testing'

// A 2x1 PNG: its header says the size the row's picture is drawn at.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC'
const SHOT = {
  path: '/tmp/screenshots/screenshot-20261207-101500-unity.png',
  width: 1600,
  height: 900,
  window: 'Unity 6000.0 - Main',
  png: PNG,
  thumb: '/9j/4AAQSkZJRg==',
  thumbWidth: 720,
  thumbHeight: 405,
}
const TOOL = 'mcp__screenshot__Screenshot'

function engine(on: Parameters<Parameters<typeof test>[1]>[1], ran: { argv?: readonly string[] }, out = { exitCode: 0, stdout: JSON.stringify(SHOT), stderr: '' }) {
  on('tool.register', (_, e) => ({ value: { tool: `mcp__screenshot__${e.name}` } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    ran.argv = e.argv
    return { value: out }
  })
}

const row = (surface: 'terminal' | 'desktop' | 'vscode' | 'mobile', tool: string, output: unknown, input: unknown = {}) => ({
  plugin: 'screenshot',
  surface,
  component: 'ToolUse' as const,
  requestId: 'call-1',
  props: { tool_use_id: 'call-1', tool, input, isRunning: false, isErrored: false, isInterrupted: false, output },
})

test('Screenshot captures the window asked for and returns the picture with its path', async ($, on) => {
  const ran: { argv?: readonly string[] } = {}
  engine(on, ran)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const r = await $.tool.call({ tool: TOOL, tool_use_id: 'call-1', window: ' Unity ' } as never)

  expect(ran.argv?.slice(-3)).toEqual(['--json', '--window', 'Unity'])
  expect(ran.argv?.[1]).toMatch(/bin\/mango-screenshot$/)
  expect(r.result).toEqual([
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
    { type: 'text', text: `Screenshot of the window "Unity 6000.0 - Main" (1600x900), saved as ${SHOT.path}` },
  ])
})

test('a failed capture is an error the model reads, with the script\'s words', async ($, on) => {
  engine(on, {}, { exitCode: 1, stdout: '', stderr: 'mango-screenshot: no window on the screen matches "Unity".\n' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const r = await $.tool.call({ tool: TOOL, tool_use_id: 'call-1', window: 'Unity' } as never)

  expect(r.deny).toMatch(/Screenshot failed: no window on the screen matches "Unity"/)
})

test('the picture is drawn on the row: an Image in a terminal, a card elsewhere', async ($, on) => {
  engine(on, {})
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r = await $.tool.call({ tool: TOOL, tool_use_id: 'call-1' } as never)

  const term = await $.ui.mount(row('terminal', TOOL, r.result))
  expect((await term.find({ type: 'Text', text: 'engine row' }))?.text).toBe('engine row')
  const image = await term.find({ type: 'Image' })
  expect(image?.props).toMatchObject({ source: { png: PNG }, alt: 'Screenshot of the window "Unity 6000.0 - Main"' })
  await term.unmount()

  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount(row(surface, TOOL, r.result))
    expect(await ui.find({ type: 'Text', text: 'engine row' })).toBeDefined()
    const box = await ui.find({ type: 'Box' })
    expect(box?.props).toMatchObject({ borderStyle: 'round' })
    const svg = await ui.find({ type: 'Svg' })
    expect(String(svg?.props.source)).toContain(`data:image/jpeg;base64,${SHOT.thumb}`)
    await ui.unmount()
  }
})

test('a PNG Claude reads is shown on its row', async ($, on) => {
  engine(on, {})
  on('tool.call', () => ({ result: { type: 'image', file: { base64: PNG, type: 'image/png', originalSize: 70 } } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
  await $.session.start({ cwd: '/', surface: 'mobile', isInteractive: true })
  const r = await $.tool.call({ tool: 'Read', tool_use_id: 'call-1', file_path: '/tmp/screenshots/a.png' } as never)

  const ui = await $.ui.mount(row('mobile', 'Read', r.result, { file_path: '/tmp/screenshots/a.png' }))
  const svg = await ui.find({ type: 'Svg' })
  expect(String(svg?.props.source)).toContain(`data:image/png;base64,${PNG}`)
  await ui.unmount()
})

test('other rows are left alone', async ($, on) => {
  engine(on, {})
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(row('terminal', 'Bash', { stdout: 'hi' }, { command: 'echo hi' }))
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  expect(await ui.find({ type: 'Box' })).toBeUndefined()
  await ui.unmount()
})
