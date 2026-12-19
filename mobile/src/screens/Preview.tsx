import { Banner } from '@/ui'

export function Preview(_: { path: string; port: number }) {
  return <Banner message="Open Mango on a phone to preview a server over SSH." />
}
