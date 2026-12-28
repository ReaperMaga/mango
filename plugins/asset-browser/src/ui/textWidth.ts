/**
 * How wide texts are on one line, as names are drawn inside `el`. Each character is measured once: the usual ones all together in the
 * page, where digits have the width the interface gives them, others on a canvas, which costs no layout.
 */
export function measureText(el: HTMLElement): (text: string) => number {
  const known = new Map<string, number>()
  const probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:var(--text-sm)'
  for (let code = 32; code < 127; code++) {
    const span = document.createElement('span')
    span.style.display = 'inline-block'
    span.textContent = String.fromCharCode(code)
    probe.append(span)
  }
  el.append(probe)
  for (const span of probe.children) known.set(span.textContent!, span.getBoundingClientRect().width)
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(probe)
  probe.remove()
  const canvas = document.createElement('canvas').getContext('2d')
  if (canvas) canvas.font = `${fontWeight} ${fontSize} ${fontFamily}`
  return (text) => {
    let sum = 0
    for (const char of text) {
      let width = known.get(char)
      if (width === undefined) known.set(char, width = canvas?.measureText(char).width ?? Number.parseFloat(fontSize))
      sum += width
    }
    return sum
  }
}
