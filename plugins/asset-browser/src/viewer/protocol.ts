/** What goes between the viewer and `model.worker.ts`. One job at a time: whoever wants two starts two workers. */
import type { Pixels } from './blend.ts'
import type { Blocks } from './dds.ts'
import type { ModelFormat } from './formats.ts'
import type { PackedModel } from './pack.ts'

export interface PictureWish {
  /** As a PNG, when the worker can make one. */
  encode: boolean
  /** Made smaller until both edges fit. */
  side: number
}

export type Job =
  | { kind: 'model'; format: ModelFormat; name: string; blob: Blob }
  | ({ kind: 'picture'; ext: string; blob: Blob } & PictureWish)

export type Decoded = Pixels | Blocks
export interface Encoded { width: number; height: number; alpha: boolean; blob: Blob }

export type ToWorker = { job: Job } | { found: Blob | null }

export type FromWorker =
  /** The job arrived: from here on a failure is the file's. */
  | { started: true }
  | { want: string }
  | { model: PackedModel }
  | { decoded: Decoded | Encoded }
  /** `own`: something the worker lacks, not the file: it is worth trying without the worker. */
  | { failed: string; own: boolean }
