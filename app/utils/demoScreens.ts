import type { Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { makeThumb } from './attachments'
import { baseName } from './paths'

// Only bundled demo assets are addressable. Never use a path from a run as a URL.
const assets = import.meta.dev ? import.meta.glob<string>('../assets/demo-invoices/*.png', { query: '?inline', import: 'default' }) : {}
const pathOf = (id: string) => `/home/agent/.local/share/mango/attachments/demo-${id}/${id}.png`
const images = new Map(Object.entries(assets).map(([key, load]) => [pathOf(baseName(key).replace(/\.png$/, '')), load]))

export async function demoImage(path: string) {
  const load = images.get(path)
  if (!load) return
  const data = (await load()).split(',')[1]!
  return { data, mime: 'image/png', size: atob(data).length, modifiedMs: 0 }
}

async function file(id: string): Promise<Attachment> {
  const path = pathOf(id)
  const image = await demoImage(path)
  if (!image) throw new Error(`Missing demo screenshot: ${id}`)
  const { data, mime, size } = image
  return { id: `demo-${id}`, path, name: baseName(path), kind: 'image', mime, size, thumb: await makeThumb(mime, data) }
}

/** Seed the invoicing sample, including earlier copies saved in the browser preview. */
export async function seedDemoScreens(run: Orchestration) {
  const [foundation, invoices, pdf] = run.phases
  if (foundation?.id !== 'ph-1' || invoices?.id !== 'ph-2' || pdf?.id !== 'ph-3') return
  if (pdf.screenshot?.file && pdf.evidence?.some(e => e.id === 'demo-invoice-original')) return
  const [clients, form, editor, before, after, desktop, mobile] = await Promise.all([
    file('clients'), file('new-client'), file('invoice-editor'), file('invoice-original'),
    file('invoice-revised'), file('desktop-export'), file('mobile-export'),
  ])
  if (!foundation.screenshot?.file) foundation.screenshot = { file: clients, caption: 'Client list', round: 1 }
  const task = foundation.tasks?.find(t => t.id === 'k-2')
  if (task && !task.screenshot?.file) task.screenshot = { file: form, caption: 'New client' }
  if (!invoices.screenshot?.file) invoices.screenshot = { file: editor, caption: 'Invoice editor', round: 2 }
  if (!pdf.screenshot?.file) pdf.screenshot = { file: after, caption: 'Invoice PDF', round: 2 }
  const capture = (image: Attachment, summary: string, round: number) => ({
    id: image.id, file: image, summary, actor: 'p-lead', source: 'agent' as const,
    at: pdf.rounds[round - 1]?.reviews[0]?.at ?? run.updatedAt, round, revision: pdf.revision ?? 0,
  })
  const screens = [
    { ...capture(before, 'Invoice PDF', 1), stale: true },
    capture(desktop, 'Desktop export', 2),
    capture(mobile, 'Mobile export', 2),
  ]
  pdf.evidence = [...(pdf.evidence ?? []).filter(e => !screens.some(s => s.id === e.id)), ...screens]
}
