import basisCode from '@asset-browser/../vendor/basis_transcoder.js?url'
import basisWasm from '@asset-browser/../vendor/basis_transcoder.wasm?url'
import dracoWasm from '@asset-browser/../vendor/draco_decoder.wasm?url'
import dracoCode from '@asset-browser/../vendor/draco_wasm_wrapper.js?url'
import type { Viewer } from '@asset-browser/viewer/types'

const VENDOR: Record<string, string> = {
  'basis_transcoder.js': basisCode,
  'basis_transcoder.wasm': basisWasm,
  'draco_decoder.wasm': dracoWasm,
  'draco_wasm_wrapper.js': dracoCode,
}

/** What shows models, pictures and sounds, with three.js: loaded for the first preview, and the decoders for the first file that needs one. */
export async function loadViewer(): Promise<Viewer> {
  const { createViewer } = await import('@asset-browser/viewer.module')
  return createViewer({
    async worker() {
      try {
        return new Worker(new URL('@asset-browser/model.worker.ts', import.meta.url), { type: 'module' })
      } catch (e) {
        console.warn('No worker for models: they are read in the window.', e)
        return null
      }
    },
    async vendor(file) {
      const url = VENDOR[file]
      if (!url) throw new Error(`No decoder ${file}`)
      return new URL(url, location.href).href
    },
  })
}
