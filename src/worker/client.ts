import type { SegmentParams } from '../engine/segment'
import type { Analysis } from '../engine/slides'
import type { FromWorker, GrabbedImage, GrabItem, LiveThumb, ToWorker, CropPlan } from './protocol'
import type { Box } from '../engine/content'

type Opened = Extract<FromWorker, { type: 'opened' }>
type Progress = Extract<FromWorker, { type: 'progress' }>

export class EngineError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message)
  }
}

/** Promise-based wrapper around the engine worker. One instance per video. */
export class EngineClient {
  private worker: Worker
  private seq = 0
  private waiters = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
  private onProgress: ((p: Progress) => void) | null = null
  private onLive: ((t: LiveThumb) => void) | null = null
  private onImage = new Map<number, (img: GrabbedImage | null, key: string) => void>()
  private dead = false
  /** The worker's script loaded and ran (it says so first thing). */
  private started = false

  constructor() {
    this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'slidesnap-engine' })
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.handle(e.data)
    this.worker.onerror = (e) => {
      e.preventDefault?.()
      // Before 'ready' the script itself failed to load: typically a tab still
      // running a previous version whose files have since been replaced.
      // After it, the worker stopped unexpectedly (most often out of memory).
      if (!this.started) this.failAll(new EngineError('The processing engine could not be loaded', 'load'))
      else this.failAll(new EngineError(e.message || 'The processing engine stopped unexpectedly', 'worker'))
    }
  }

  private send(msg: ToWorker, transfer: Transferable[] = []) {
    if (this.dead) throw new EngineError('Engine stopped', 'stopped')
    this.worker.postMessage(msg, transfer)
  }

  private wait<T>(key: string): Promise<T> {
    return new Promise<T>((resolve, reject) => this.waiters.set(key, { resolve: resolve as (v: unknown) => void, reject }))
  }

  private settle(key: string, value: unknown) {
    const w = this.waiters.get(key)
    if (w) {
      this.waiters.delete(key)
      w.resolve(value)
    }
  }

  private failAll(err: unknown) {
    for (const w of this.waiters.values()) w.reject(err)
    this.waiters.clear()
  }

  private handle(m: FromWorker) {
    switch (m.type) {
      case 'ready':
        this.started = true
        return
      case 'opened':
        return this.settle('open', m)
      case 'progress':
        return this.onProgress?.(m)
      case 'live':
        return this.onLive?.(m.thumb)
      case 'scanned':
        return this.settle('scan', m.samples)
      case 'analyzed':
        return this.settle(`analyze:${m.id}`, m.result)
      case 'grabbed':
        return this.onImage.get(m.id)?.(m.image, m.image.key)
      case 'grabFailed':
        return this.onImage.get(m.id)?.(null, m.key)
      case 'grabDone':
        this.onImage.delete(m.id)
        return this.settle(`grab:${m.id}`, undefined)
      case 'error':
        return this.failAll(new EngineError(m.message, m.code))
    }
  }

  open(file: File): Promise<Opened> {
    const p = this.wait<Opened>('open')
    this.send({ type: 'open', file })
    return p
  }

  scan(fps: number, onProgress: (p: Progress) => void, onLive: (t: LiveThumb) => void): Promise<number> {
    this.onProgress = onProgress
    this.onLive = onLive
    const p = this.wait<number>('scan')
    this.send({ type: 'scan', fps })
    return p
  }

  beginFeed(duration: number, onLive: (t: LiveThumb) => void) {
    this.onLive = onLive
    this.send({ type: 'beginFeed', duration })
  }
  feed(t: number, bitmap: ImageBitmap, done: number, total: number) {
    this.send({ type: 'feed', t, bitmap, done, total }, [bitmap])
  }
  endFeed(): Promise<number> {
    const p = this.wait<number>('scan')
    this.send({ type: 'endFeed' })
    return p
  }

  analyze(params: SegmentParams): Promise<Analysis> {
    const id = ++this.seq
    const p = this.wait<Analysis>(`analyze:${id}`)
    this.send({ type: 'analyze', id, params })
    return p
  }

  derive(runs: Array<{ startIdx: number; endIdx: number }>, params: SegmentParams): Promise<Analysis> {
    const id = ++this.seq
    const p = this.wait<Analysis>(`analyze:${id}`)
    this.send({ type: 'derive', id, runs, params })
    return p
  }

  grab(items: GrabItem[], crop: CropPlan, onImage: (img: GrabbedImage | null, key: string) => void): Promise<void> {
    const id = ++this.seq
    this.onImage.set(id, onImage)
    const p = this.wait<void>(`grab:${id}`)
    this.send({ type: 'grab', id, items, crop })
    return p
  }

  /** Pick the sharpest of the given full-resolution bitmaps and encode it. */
  encode(key: string, frames: Array<{ t: number; bitmap: ImageBitmap }>, crop: CropPlan, box?: Box | null): Promise<GrabbedImage | null> {
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      this.onImage.set(id, (img) => {
        this.onImage.delete(id)
        resolve(img)
      })
      this.waiters.set(`encode:${id}`, { resolve: () => {}, reject })
      this.send(
        { type: 'encode', id, key, frames, crop, box },
        frames.map((f) => f.bitmap),
      )
    }).finally(() => this.waiters.delete(`encode:${id}`)) as Promise<GrabbedImage | null>
  }

  pause() {
    this.send({ type: 'pause' })
  }
  resume() {
    this.send({ type: 'resume' })
  }
  cancel() {
    if (!this.dead) this.send({ type: 'cancel' })
  }

  terminate() {
    if (this.dead) return
    this.dead = true
    this.worker.terminate()
    this.failAll(new EngineError('Cancelled', 'cancelled'))
  }
}
