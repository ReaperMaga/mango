/** Built into `viewer.js`: everything that opens models, pictures and sounds, loaded when the first of them is needed. */
import { Decoders, endMeshopt } from './viewer/decoders.ts'
import { releaseShaders } from './viewer/load.ts'
import { Looks } from './viewer/look.ts'
import { Offscreen } from './viewer/offscreen.ts'
import { openPicture } from './viewer/pictures.ts'
import { isAbort, sentence, ViewerError } from './viewer/formats.ts'
import { peaksOf } from './viewer/sound.ts'
import type { CreateViewer, ModelView } from './viewer/types.ts'
import { createModelView } from './viewer/view.ts'
import { Workers } from './viewer/workers.ts'

export const createViewer: CreateViewer = host => {
  const workers = new Workers(host)
  // Thumbnails have decoders of their own: ending one must not end what the person is waiting for.
  const behind = new Decoders(host)
  const offscreen = new Offscreen(() => {
    behind.dispose()
    if (!views.size) {
      releaseShaders()
      endMeshopt()
    }
  })
  const tools = { workers, offscreen, decoders: behind }
  const looks = new Looks(tools)
  const views = new Set<ModelView>()

  return {
    model(el) {
      const decoders = new Decoders(host)
      const view = createModelView(el, { workers, offscreen, decoders }, () => {
        views.delete(view)
        decoders.dispose()
        if (!views.size) endMeshopt()
      })
      views.add(view)
      return view
    },
    async picture(name, blob, signal) {
      try {
        return await openPicture(name, blob, tools, signal)
      } catch (error) {
        throw isAbort(error) ? error : new ViewerError(sentence(error))
      }
    },
    look: (source, signal, opts) => looks.look(source, signal, opts),
    peaks: peaksOf,
    dispose() {
      for (const view of [...views]) view.dispose()
      offscreen.release(true)
      behind.dispose()
      releaseShaders()
      endMeshopt()
      workers.dispose()
    },
  }
}
