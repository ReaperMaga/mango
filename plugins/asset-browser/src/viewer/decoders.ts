/** The Draco and Basis decoders, made when a model needs them. Each works in workers of its own. */
import { LoadingManager, type CompressedTexture, type WebGLRenderer } from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { withoutEval } from './basis.ts'
import { bounded, checkSize, damaged } from './formats.ts'
import { declaredSize } from './sniff.ts'
import { drawsSlowly } from './stage.ts'
import type { ViewerHost } from './types.ts'

/** Basis' transcoder believes the size a file gives; it is looked at first. */
class CheckedKTX2Loader extends KTX2Loader {
  override parse(...[buffer, onLoad, onError]: Parameters<KTX2Loader['parse']>): void {
    try {
      const size = declaredSize('ktx2', buffer)
      if (!size) throw damaged()
      checkSize(size.width, size.height)
      // A transcoder that could not start never says so.
      const made = new Promise<CompressedTexture>((resolve, reject) => super.parse(buffer, resolve as never, reject))
      bounded(made, undefined, 60_000).then(onLoad as never, onError as never)
    } catch (error) {
      onError?.(error as never)
    }
  }
}

export class Decoders {
  private readonly host: ViewerHost
  private dracoLoader: Promise<DRACOLoader> | null = null
  private ktx2Loader: Promise<KTX2Loader> | null = null
  private readonly urls: string[] = []

  constructor(host: ViewerHost) {
    this.host = host
  }

  draco(): Promise<DRACOLoader> {
    return this.dracoLoader ??= this.kept('dracoLoader', async () => {
      const [js, wasm] = await Promise.all([this.host.vendor('draco_wasm_wrapper.js'), this.host.vendor('draco_decoder.wasm')])
      return new DRACOLoader().setDecoderPath({ js, wasm } as never)
    })
  }

  ktx2(renderer: WebGLRenderer): Promise<KTX2Loader> {
    return this.ktx2Loader ??= this.kept('ktx2Loader', async () => {
      const [js, wasm] = await Promise.all([this.host.vendor('basis_transcoder.js'), this.host.vendor('basis_transcoder.wasm')])
      const answer = await fetch(js)
      if (!answer.ok) throw new Error('No Basis transcoder')
      const plain = URL.createObjectURL(new Blob([withoutEval(await answer.text())], { type: 'text/javascript' }))
      this.urls.push(plain)
      const files: Record<string, string> = { 'vendor/basis_transcoder.js': plain, 'vendor/basis_transcoder.wasm': wasm }
      const manager = new LoadingManager().setURLModifier(url => files[url] ?? (url.startsWith('blob:') ? url : 'blob:blocked'))
      const loader = new CheckedKTX2Loader(manager).setTranscoderPath('vendor/').setWorkerLimit(2).detectSupport(renderer)
      // The processor unpacks a compressed texture for every pixel it draws: one model took half a minute.
      if (await drawsSlowly(renderer)) {
        const { workerConfig } = loader as unknown as { workerConfig: Record<string, boolean> }
        for (const format of Object.keys(workerConfig)) workerConfig[format] = false
      }
      return loader
    })
  }

  meshopt(): typeof MeshoptDecoder {
    MeshoptDecoder.useWorkers(1)
    return MeshoptDecoder
  }

  async texture(renderer: WebGLRenderer, buffer: ArrayBuffer): Promise<CompressedTexture> {
    const loader = await this.ktx2(renderer)
    return new Promise((resolve, reject) => loader.parse(buffer, resolve as never, reject))
  }

  private async kept<T>(slot: 'dracoLoader' | 'ktx2Loader', make: () => Promise<T>): Promise<T> {
    try {
      return await make()
    } catch (error) {
      this[slot] = null
      throw error
    }
  }

  /** Ends the workers, whatever they are at; the next model that needs them starts new ones. */
  dispose(): void {
    void this.dracoLoader?.then(l => l.dispose(), () => {})
    void this.ktx2Loader?.then(l => l.dispose(), () => {})
    this.dracoLoader = this.ktx2Loader = null
    for (const url of this.urls.splice(0)) URL.revokeObjectURL(url)
  }
}

export function endMeshopt(): void {
  MeshoptDecoder.useWorkers(0)
}
