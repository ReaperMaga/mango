/** Mango's tokens for what is not CSS: canvases and three.js. */

let pixel: CanvasRenderingContext2D | null = null

/** Tokens (`--accent`) as `rgb(…)`. three takes no oklch, so the browser converts them: into one pixel, and back out. */
export function resolveTokens<K extends string>(tokens: Record<K, string>): Record<K, string> {
  pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const probe = document.createElement('span')
  probe.style.display = 'none'
  document.body.append(probe)
  const out = {} as Record<K, string>
  for (const key in tokens) {
    probe.style.color = `var(${tokens[key]})`
    const css = getComputedStyle(probe).color
    if (!pixel) { out[key] = css; continue }
    pixel.clearRect(0, 0, 1, 1)
    pixel.fillStyle = css
    pixel.fillRect(0, 0, 1, 1)
    const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data
    out[key] = `rgb(${r}, ${g}, ${b})`
  }
  probe.remove()
  return out
}

/** How much larger the person has text than it is by itself. */
export const textScale = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) || 1

/** Calls `changed` after the theme, the colour scheme, the font, the size of text or a token on the root became another. Returns how to stop. */
export function watchTheme(changed: () => void): () => void {
  let frame = 0
  const seen = new MutationObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(changed)
  })
  seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-scheme', 'data-text-size', 'data-font-ui', 'style', 'class'] })
  return () => {
    cancelAnimationFrame(frame)
    seen.disconnect()
  }
}
