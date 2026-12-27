/**
 * XML for the worker, which has no DOMParser: as much of a document as three's Collada and 3MF loaders use. Entities a
 * file defines itself stay as they are written, so a small file cannot grow into an endless one.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (text: string) => (text.includes('&')
  ? text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? all
    const code = dec ? Number(dec) : Number.parseInt(hex!, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
  : text)

const local = (name: string) => name.slice(name.indexOf(':') + 1)

interface Attribute { name: string; value: string }
type Node = XmlElement | XmlText

class XmlText {
  readonly nodeType = 3
  readonly nodeName = '#text'
  readonly textContent: string
  constructor(text: string) {
    this.textContent = text
  }
}

export class XmlElement {
  readonly nodeType: number = 1
  readonly nodeName: string
  readonly parentElement: XmlElement | null
  readonly childNodes: Node[] = []
  private readonly written: string
  private read: Attribute[] | null = null

  constructor(name: string, written: string, parent: XmlElement | null) {
    this.nodeName = name
    this.written = written
    this.parentElement = parent
  }

  /** Read when somebody asks: a model has millions of elements, and most are asked once. */
  get attributes(): Attribute[] {
    return this.read ??= Array.from(this.written.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), m => ({ name: m[1]!, value: decode(m[2] ?? m[3]!) }))
  }

  get children(): XmlElement[] {
    return this.childNodes.filter((n): n is XmlElement => n.nodeType === 1)
  }

  get textContent(): string {
    const { childNodes } = this
    if (childNodes.length === 1 && childNodes[0]!.nodeType === 3) return childNodes[0]!.textContent
    const parts: string[] = []
    for (const node of walk(this)) if (node.nodeType === 3) parts.push(node.textContent)
    return parts.join('')
  }

  getAttribute(name: string): string | null {
    return this.attributes.find(a => a.name === name)?.value ?? null
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null
  }

  /** Whatever the namespace: these files use one name for one thing. */
  getAttributeNS(_: string | null, name: string): string | null {
    return this.attributes.find(a => local(a.name) === name)?.value ?? null
  }

  getElementsByTagName(name: string): XmlElement[] {
    return this.all(e => name === '*' || e.nodeName === name)
  }

  getElementsByTagNameNS(_: string | null, name: string): XmlElement[] {
    return this.all(e => name === '*' || local(e.nodeName) === name)
  }

  /** `name`, `outer inner` and `[attribute="value"]`: nothing else is asked for. */
  querySelectorAll(selector: string): XmlElement[] {
    const attribute = /^\[([\w:]+)="(.*)"\]$/.exec(selector)
    if (attribute) return this.all(e => e.getAttribute(attribute[1]!) === attribute[2])
    const names = selector.trim().split(/\s+/)
    const last = names.pop()!
    return this.all(e => {
      if (local(e.nodeName) !== last) return false
      let wanted = names.length - 1
      for (let up = e.parentElement; up && wanted >= 0; up = up.parentElement) if (local(up.nodeName) === names[wanted]) wanted--
      return wanted < 0
    })
  }

  querySelector(selector: string): XmlElement | null {
    return this.querySelectorAll(selector)[0] ?? null
  }

  private all(test: (element: XmlElement) => boolean): XmlElement[] {
    const out: XmlElement[] = []
    for (const node of walk(this)) if (node.nodeType === 1 && test(node as XmlElement)) out.push(node as XmlElement)
    return out
  }
}

/** Everything under `root`, in the order it is written. */
function* walk(root: XmlElement): Generator<Node> {
  const stack: [nodes: Node[], next: number][] = [[root.childNodes, 0]]
  while (stack.length) {
    const top = stack.at(-1)!
    const node = top[0][top[1]++]
    if (!node) { stack.pop(); continue }
    yield node
    if (node.nodeType === 1) stack.push([(node as XmlElement).childNodes, 0])
  }
}

class XmlDocument extends XmlElement {
  override readonly nodeType = 9
  get documentElement(): XmlElement | undefined {
    return this.children[0]
  }
}

export function parseXml(text: string): XmlDocument {
  const broken = () => new Error('Not well-formed XML')
  const document = new XmlDocument('#document', '', null)
  let open: XmlElement = document
  const after = (what: string, from: number) => {
    const at = text.indexOf(what, from)
    if (at < 0) throw broken()
    return at + what.length
  }
  for (let at = 0; at < text.length;) {
    const tag = text.indexOf('<', at)
    if (tag !== at && open !== document) {
      const words = text.slice(at, tag < 0 ? undefined : tag)
      // Line breaks between elements are most of a file, and mean nothing in these formats.
      if (/\S/.test(words)) open.childNodes.push(new XmlText(decode(words)))
    }
    if (tag < 0) break
    if (text.startsWith('<!--', tag)) at = after('-->', tag + 4)
    else if (text.startsWith('<![CDATA[', tag)) {
      at = after(']]>', tag)
      open.childNodes.push(new XmlText(text.slice(tag + 9, at - 3)))
    } else if (text[tag + 1] === '?') at = after('?>', tag)
    else if (text[tag + 1] === '!') {
      const bracket = text.indexOf('[', tag), end = after('>', tag)
      at = bracket >= 0 && bracket < end ? after('>', after(']', bracket)) : end
    } else if (text[tag + 1] === '/') {
      at = after('>', tag)
      if (text.slice(tag + 2, at - 1).trim() !== open.nodeName || !open.parentElement) throw broken()
      open = open.parentElement
    } else {
      at = after('>', tag)
      // A `>` inside quotes does not end the tag.
      while ((text.slice(tag, at).match(/"/g)?.length ?? 0) % 2) at = after('>', at)
      const empty = text[at - 2] === '/'
      const inside = text.slice(tag + 1, at - (empty ? 2 : 1))
      const name = /^[^\s]+/.exec(inside)?.[0]
      if (!name) throw broken()
      const element = new XmlElement(name, inside.slice(name.length), open)
      open.childNodes.push(element)
      if (!empty) open = element
    }
  }
  if (open !== document || !document.documentElement) throw broken()
  return document
}

/** Where there is no DOMParser, this one takes its place. */
export function provideDomParser(): void {
  const scope = globalThis as { DOMParser?: unknown }
  scope.DOMParser ??= class {
    parseFromString(text: string) {
      return parseXml(text)
    }
  }
}
