import type { Register } from 'claude-code'

/**
 * screenshot: a Screenshot tool for Linux machines with an X display, and the pictures it takes
 * (and the PNG or JPEG files Claude reads) drawn on their tool call's row: an Image in a terminal,
 * a card with the picture elsewhere (a desktop app, the mobile apps).
 *
 * The capture itself is `bin/mango-screenshot` (Python 3, Pillow, xwd), run with no shell.
 */

const TOOL = 'mcp__screenshot__Screenshot'
const PICTURE = /\.(png|jpe?g)$/i

/** What a row draws: the PNG a terminal shows, and a small JPEG a card embeds. */
interface Picture {
  png?: string
  thumb?: string
  thumbMime?: string
  width: number
  height: number
  alt: string
}

/** Pictures by tool_use_id, made when the call ran. Kept for the most recent calls only. */
const pictures = new Map<string, Picture>()
const KEEP = 40

function remember(id: string | undefined, p: Picture) {
  if (!id) return
  pictures.set(id, p)
  while (pictures.size > KEEP) pictures.delete(pictures.keys().next().value as string)
}

interface Shot {
  path: string
  width: number
  height: number
  window: string | null
  png: string
  thumb?: string
  thumbWidth?: number
  thumbHeight?: number
}

/** What a card's SVG may hold (an Svg's source is at most 131072 characters). */
const CARD_CHARS = 120_000
/** What a terminal's Image may hold (2 MiB decoded). */
const TERMINAL_B64 = Math.floor((2 * 1024 * 1024 * 4) / 3) - 16

/** Width and height from a PNG's header, base64. */
function pngSize(b64: string): { width: number; height: number } | undefined {
  try {
    const head = atob(b64.slice(0, 32))
    if (!head.startsWith('\x89PNG')) return undefined
    const at = (i: number) => ((head.charCodeAt(i) << 24) | (head.charCodeAt(i + 1) << 16) | (head.charCodeAt(i + 2) << 8) | head.charCodeAt(i + 3)) >>> 0
    return { width: at(16), height: at(20) }
  } catch {
    return undefined
  }
}

function script($: { plugin: { root: string } }): string {
  return `${$.plugin.root}/bin/mango-screenshot`
}


export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'Screenshot',
      description:
        'Takes a screenshot of a window, or of the whole screen, on this Linux machine\'s X display (the desktop a person sees, ' +
        'the GPU desktop or Mango\'s desktop) and returns the picture with the path of the PNG saved under /tmp/screenshots/. ' +
        'Use it whenever the user asks for a screenshot or wants to see what an app on the screen shows. ' +
        'Pass `window` (part of a window title, such as "Unity") to capture that window alone; a single window is sharper ' +
        'and more reliable than the whole screen.',
      inputSchema: {
        type: 'object',
        properties: {
          window: { type: 'string', description: 'Part of the window title (or WM class) to capture, for example "Unity". Leave out for the whole screen.' },
        },
        additionalProperties: false,
      },
      isDeferred: false,
    })
    return next(e)
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    const window = typeof e.window === 'string' ? e.window.trim() : ''
    let ran
    try {
      ran = await $.process.run(['python3', script($), '--json', ...(window ? ['--window', window] : [])], { timeoutMs: 60_000 })
    } catch (err) {
      return { deny: `Screenshot could not run python3: ${(err as Error).message}. This tool needs Linux with Python 3, Pillow and xwd.` }
    }
    if (ran.exitCode !== 0) {
      const why = ran.stderr.trim().replace(/^mango-screenshot: /, '') || `it ended with code ${ran.exitCode}`
      return { deny: `Screenshot failed: ${why}` }
    }
    let shot: Shot
    try {
      shot = JSON.parse(ran.stdout) as Shot
    } catch {
      return { deny: 'Screenshot failed: the capture script printed no result.' }
    }
    const what = shot.window ? `the window "${shot.window}"` : 'the whole screen'
    remember(e.tool_use_id, {
      png: shot.png.length <= TERMINAL_B64 ? shot.png : undefined,
      thumb: shot.thumb,
      thumbMime: 'image/jpeg',
      width: shot.width,
      height: shot.height,
      alt: `Screenshot of ${what}`,
    })
    return {
      result: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: shot.png } },
        { type: 'text', text: `Screenshot of ${what} (${shot.width}x${shot.height}), saved as ${shot.path}` },
      ],
    }
  }).catch(() => ({ deny: 'Screenshot failed: the plugin hit an error of its own. Try again.' }))

  // A picture Claude reads is shown too, so the person sees what Claude sees.
  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const ran = await next(e)
    try {
      if (ran.deny !== undefined || ran.isError || !PICTURE.test(e.file_path)) return ran
      const out = ran.result as { type?: string; file?: { base64?: string; type?: string } } | undefined
      if (out?.type !== 'image' || !out.file?.base64) return ran
      const b64 = out.file.base64
      const mime = out.file.type ?? 'image/png'
      const size = mime === 'image/png' ? pngSize(b64) : undefined
      if (size && b64.length <= CARD_CHARS) {
        remember(e.tool_use_id, { png: b64, thumb: b64, thumbMime: mime, ...size, alt: e.file_path })
        return ran
      }
      // Larger, or a JPEG: the script makes the previews (where it can run: Linux with Pillow).
      const made = await $.process.run(['python3', script($), '--preview', e.file_path], { timeoutMs: 20_000 }).catch(() => undefined)
      if (made?.exitCode === 0) {
        const p = JSON.parse(made.stdout) as Shot
        remember(e.tool_use_id, { png: p.png.length <= TERMINAL_B64 ? p.png : undefined, thumb: p.thumb, thumbMime: 'image/jpeg', width: p.width, height: p.height, alt: e.file_path })
      }
    } catch { /* no picture on the row; the read itself stands */ }
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const p = e.props
    if (p.isRunning || p.isErrored || p.isInterrupted || (p.tool !== TOOL && p.tool !== 'Read')) return next(e)
    const pic = pictures.get(p.tool_use_id) ?? (p.tool === TOOL ? fromOutput(p.output) : undefined)
    if (!pic) return next(e)
    const row = await next(e)

    if (e.surface === 'terminal') {
      if (!pic.png) return row
      const { Box, Image } = $.ui.resolve(e)
      const columns = Math.max(16, Math.min(100, (e.viewport?.columns ?? 80) - 6))
      const rows = Math.max(4, Math.min(40, Math.round((columns * pic.height) / pic.width / 2)))
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          {row}
          <Image source={{ png: pic.png }} columns={columns} rows={rows} alt={pic.alt} />
        </Box>
      )
    }

    if (!pic.thumb) return row
    const { Box, Svg } = $.ui.resolve(e)
    // The card is the thumbnail's size at most, scaled down to the slot by the surface.
    const tw = pic.thumbMime === 'image/jpeg' ? Math.min(720, pic.width) : pic.width
    const th = Math.max(1, Math.round((tw * pic.height) / pic.width))
    const href = `data:${pic.thumbMime ?? 'image/jpeg'};base64,${pic.thumb}`
    const source =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${tw}" height="${th}" viewBox="0 0 ${tw} ${th}">` +
      `<image width="${tw}" height="${th}" href="${href}" xlink:href="${href}"/></svg>`
    if (source.length > 131_072) return row
    return (
      <Box flexDirection="column" borderStyle="round">
        {row}
        <Svg source={source} alt={pic.alt} width={tw} height={th} />
      </Box>
    )
  })
}

/** A Screenshot row drawn without a picture kept for it (after a reload): its PNG, for a terminal. */
function fromOutput(output: unknown): Picture | undefined {
  if (!Array.isArray(output)) return undefined
  const img = output.find((b: any) => b?.type === 'image' && typeof b?.source?.data === 'string') as { source: { data: string } } | undefined
  if (!img || img.source.data.length > TERMINAL_B64) return undefined
  const size = pngSize(img.source.data)
  return size ? { png: img.source.data, ...size, alt: 'Screenshot' } : undefined
}
