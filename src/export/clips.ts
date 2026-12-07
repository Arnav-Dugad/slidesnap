import type { ClipRequest, ClipResponse } from './clip.worker'

export interface ClipResult {
  blob: Blob
  ext: string
  /** Exact start/end (s) after finding the cut frames. */
  start: number
  end: number
}

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, { resolve: (r: ClipResult) => void; reject: (e: Error) => void; onProgress?: (p: number) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./clip.worker.ts', import.meta.url), { type: 'module', name: 'slidesnap-clips' })
  worker.onmessage = (e: MessageEvent<ClipResponse>) => {
    const m = e.data
    const w = waiting.get(m.id)
    if (!w) return
    if (m.type === 'progress') w.onProgress?.(m.p)
    else {
      waiting.delete(m.id)
      if (m.type === 'done') w.resolve({ blob: m.blob, ext: m.ext, start: m.start, end: m.end })
      else w.reject(new Error(m.message))
    }
  }
  worker.onerror = () => {
    for (const w of waiting.values()) w.reject(new Error('The clip exporter stopped unexpectedly'))
    waiting.clear()
    worker = null
  }
  return worker
}

/** Cut one clip out of `file` (cropped, re-encoded). One at a time: the encoder is the bottleneck. */
export function exportClip(
  file: File,
  start: number,
  end: number,
  crop: ClipRequest['crop'],
  onProgress?: (p: number) => void,
  accel?: ClipRequest['accel'],
): Promise<ClipResult> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, onProgress })
    const msg: ClipRequest = { type: 'clip', id, file, start, end, crop, accel }
    getWorker().postMessage(msg)
  })
}
