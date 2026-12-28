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

export type ToWorker = { job: Job } | { found: Blob | null; ask: number }

export type FromWorker =
  /** The job arrived: from here on a failure is the file's. */
  | { started: true }
  /** Another file. Many may be asked for at once: `ask` says which one an answer is for. */
  | { want: string; ask: number }
  | { model: PackedModel }
  | { decoded: Decoded | Encoded }
  /** `own`: something the worker lacks, not the file: it is worth trying without the worker. */
  | { failed: string; own: boolean; lacks: string[] }
