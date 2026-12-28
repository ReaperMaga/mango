/** What a tile shows of a file. One at a time, so that a folder of models never takes the window. */
import { Group, Vector3 } from 'three'
import type { Info } from '../model.ts'
import { blendThumbnail } from './blend.ts'
import { bounded, extOf, isAbort, isModel, isPicture, isSound, lacksOf, sentence, throwIfAborted } from './formats.ts'
import { loadModel } from './load.ts'
import { lookAtPicture, pixelsThumbnail, THUMB, thumbnail, type PictureTools } from './pictures.ts'
import { lookAtSound } from './sound.ts'
import { drawn, fit, VIEW } from './stage.ts'
import type { Look, LookOptions, ModelSource } from './types.ts'

const SIDES = [VIEW, new Vector3(-VIEW.x, VIEW.y, -VIEW.z), new Vector3(0, 0, 1), new Vector3(1, 0, 0)]
/** Behind a sheet: dark and light models both stand out from it. */
const SHEET_GROUND = '#b4b8bf'

/** Until the window has had its turn: a frame drawn, a click answered. */
const breath = () => new Promise<void>(resolve => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 100 })
  else setTimeout(resolve, 16)
})

export class Looks {
  private last: Promise<unknown> = Promise.resolve()
  private readonly tools: PictureTools

  constructor(tools: PictureTools) {
    this.tools = tools
  }

  look(source: ModelSource, signal?: AbortSignal, opts?: LookOptions): Promise<Look> {
    const turn = this.last.then(async () => {
      throwIfAborted(signal)
      await breath()
      throwIfAborted(signal)
      try {
        return await this.make(source, signal, opts)
      } catch (error) {
        if (signal?.aborted || isAbort(error)) {
          // The decoders may still be at it.
          this.tools.decoders.dispose()
          throw new DOMException('Aborted', 'AbortError')
        }
        const lacks = lacksOf(error).slice(0, 12)
        return { info: { failed: sentence(error), ...(lacks.length ? { lacks } : {}) }, thumb: null }
      }
    })
    this.last = turn.catch(() => {})
    // Whoever waits in the line leaves at once.
    return signal ? bounded(turn, signal, 2 ** 31 - 1) : turn
  }

  private async make(source: ModelSource, signal?: AbortSignal, opts?: LookOptions): Promise<Look> {
    const ext = extOf(source.name)
    if (isModel(ext)) return this.model(source, signal, opts?.sheet)
    if (isPicture(ext)) {
      const { width, height, thumb } = await bounded(lookAtPicture(source.name, source.blob, this.tools, signal), signal)
      return { info: { width, height }, thumb }
    }
    if (isSound(ext)) return { info: await bounded(lookAtSound(source.blob, signal), signal), thumb: null }
    if (ext === 'blend') {
      const pixels = await blendThumbnail(source.blob)
      return { info: {}, thumb: pixels && await pixelsThumbnail(pixels, true) }
    }
    return { info: {}, thumb: null }
  }

  private model(source: ModelSource, signal?: AbortSignal, sheet?: number): Promise<Look> {
    return this.tools.offscreen.use(async ({ renderer, scene, camera }) => {
      const model = await loadModel(source, this.tools, { renderer, side: sheet ? 1024 : 512, signal })
      try {
        await breath()
        throwIfAborted(signal)
        const info: Info = model.info
        const longest = Math.max(...model.box.getSize(new Vector3())) || 1
        model.root.updateMatrixWorld(true)
        const points = model.points.map(v => v / longest)
        const { root } = model
        // Around the root: its own transform is the file's.
        const stand = new Group()
        stand.scale.setScalar(1 / longest)
        stand.add(root)
        scene.add(stand)
        try {
          const aim = (from: Vector3) => {
            const distance = camera.position.distanceTo(fit(camera, points, from, 0.03))
            camera.near = Math.max(0.001, distance - 2)
            camera.far = distance + 2
            camera.updateProjectionMatrix()
          }
          aim(VIEW)
          stand.updateMatrixWorld(true)
          await bounded(renderer.compileAsync(stand, camera, scene), signal, 20_000)
          throwIfAborted(signal)
          // Twice the size, scaled down after: thin parts stay whole.
          renderer.setPixelRatio(1)
          const wide = sheet ?? THUMB * 2
          if (renderer.domElement.width !== wide) {
            // A canvas is only resized once all that was asked of the graphics card is done, and the window waits with it.
            await drawn(renderer, signal)
            renderer.setSize(wide, wide, false)
          }
          if (sheet) {
            const canvas = document.createElement('canvas')
            // A ball looks the same from everywhere.
            const sides = extOf(source.name) === 'mat' ? [VIEW] : SIDES
            canvas.width = canvas.height = sheet * Math.min(2, sides.length)
            const on = canvas.getContext('2d')!
            on.fillStyle = SHEET_GROUND
            on.fillRect(0, 0, canvas.width, canvas.height)
            for (const [i, side] of sides.entries()) {
              aim(side)
              renderer.render(scene, camera)
              await drawn(renderer, signal)
              on.drawImage(renderer.domElement, (i % 2) * sheet, i > 1 ? sheet : 0)
            }
            return { info, missing: model.missing, thumb: await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.88)) }
          }
          renderer.render(scene, camera)
          await drawn(renderer, signal)
          return { info, missing: model.missing, thumb: await thumbnail(renderer.domElement, THUMB * 2, THUMB * 2, true) }
        } finally {
          scene.remove(stand)
          renderer.renderLists.dispose()
        }
      } finally {
        model.dispose()
      }
    })
  }
}
