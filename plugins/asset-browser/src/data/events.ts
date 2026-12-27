/** Reads `event:` / `data:` blocks out of a text stream as it comes. */
export function eventReader(emit: (event: string, data: string) => void): (text: string) => void {
  let buffer = ''
  let event = ''
  let data: string[] = []
  return (text) => {
    buffer += text
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const raw of lines) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
      if (!line) {
        if (data.length) emit(event || 'message', data.join('\n'))
        event = ''
        data = []
        continue
      }
      const colon = line.indexOf(':')
      // One that begins with a colon is a comment: the server's sign of life.
      if (colon === 0) continue
      const field = colon < 0 ? line : line.slice(0, colon)
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
      if (field === 'event') event = value
      else if (field === 'data') data.push(value)
    }
  }
}
