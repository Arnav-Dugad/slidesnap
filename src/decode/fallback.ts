/**
 * Fallback decoding through a <video> element, for containers/codecs that
 * WebCodecs + mp4box can't handle (WebM, fragmented MP4, …). Seeks frame by
 * frame and hands small bitmaps to the worker, so analysis is identical.
 */
import { workSize } from '../engine/signature'
import type { EngineClient } from '../worker/client'
import type { GrabbedImage, GrabItem, CropPlan } from '../worker/protocol'

export class PlaybackError extends Error {}

export class VideoElementSource {
  readonly video: HTMLVideoElement
  private url: string

  private constructor(file: File) {
    this.url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    v.crossOrigin = 'anonymous'
    v.src = this.url
    this.video = v
  }

  static async open(file: File): Promise<VideoElementSource> {
    const s = new VideoElementSource(file)
    const v = s.video
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new PlaybackError('Timed out reading the video')), 20000)
      v.onloadeddata = () => {
        clearTimeout(timer)
        resolve()
      }
      v.onerror = () => {
        clearTimeout(timer)
        reject(new PlaybackError(v.error?.message || 'This browser can’t play this video'))
      }
    })
    if (!v.videoWidth || !v.videoHeight) {
      s.dispose()
      throw new PlaybackError('No video track could be decoded')
    }
    return s
  }

  get duration(): number {
    const d = this.video.duration
    return Number.isFinite(d) ? d : 0
  }

  seek(t: number): Promise<void> {
    const v = this.video
    return new Promise((resolve) => {
      const target = Math.max(0, Math.min(this.duration - 0.001, t))
      if (Math.abs(v.currentTime - target) < 1e-4 && v.readyState >= 2) return resolve()
      const timer = setTimeout(done, 4000)
      function done() {
        clearTimeout(timer)
        v.removeEventListener('seeked', done)
        resolve()
      }
      v.addEventListener('seeked', done)
      v.currentTime = target
    })
  }

  async poster(): Promise<Blob> {
    await this.seek(Math.min(1, this.duration * 0.1))
    const w = Math.min(960, this.video.videoWidth)
    const h = Math.round((w * this.video.videoHeight) / this.video.videoWidth)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(this.video, 0, 0, w, h)
    return new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85))
  }

  async scan(
    fps: number,
    client: EngineClient,
    hooks: {
      onProgress: (done: number, total: number) => void
      onLive: Parameters<EngineClient['beginFeed']>[1]
      isCancelled: () => boolean
      pauseGate: () => Promise<void> | null
    },
  ): Promise<number> {
    const dur = this.duration
    const eff = Math.max(1, Math.min(fps, 12000 / Math.max(1, dur)))
    const total = Math.max(1, Math.floor(dur * eff))
    const { w, h } = workSize(this.video.videoWidth, this.video.videoHeight)
    client.beginFeed(dur, hooks.onLive)
    for (let i = 0; i < total; i++) {
      if (hooks.isCancelled()) break
      const gate = hooks.pauseGate()
      if (gate) await gate
      const t = i / eff
      await this.seek(t)
      const bmp = await createImageBitmap(this.video, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
      client.feed(t, bmp, i + 1, total)
      hooks.onProgress(i + 1, total)
    }
    return client.endFeed()
  }

  /** Full-resolution bitmap of the frame at `t`. */
  async capture(t: number): Promise<ImageBitmap> {
    await this.seek(t)
    return createImageBitmap(this.video)
  }

  async grab(items: GrabItem[], client: EngineClient, crop: CropPlan, onImage: (img: GrabbedImage | null, key: string) => void, isCancelled: () => boolean) {
    for (const it of items) {
      if (isCancelled()) return
      const frames = []
      for (const t of it.times) frames.push({ t, bitmap: await this.capture(t) })
      onImage(await client.encode(it.key, frames, crop, it.box), it.key)
    }
  }

  dispose() {
    this.video.removeAttribute('src')
    this.video.load()
    URL.revokeObjectURL(this.url)
  }
}
