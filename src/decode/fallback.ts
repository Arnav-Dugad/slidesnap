/**
 * Fallback decoding through a <video> element, for containers/codecs that
 * WebCodecs + mp4box can't handle (WebM, fragmented MP4, …). Hands small
 * bitmaps to the worker, so analysis is identical.
 *
 * Where the browser has requestVideoFrameCallback, frames are taken while the
 * video *plays* (at 4× speed) rather than by seeking frame by frame. In Chrome
 * a VP8 WebM stops decoding after its first seek: every later seek stalls
 * until a timeout and returns a stale frame. Playing is also much faster. Each
 * playthrough uses a fresh element, whose one seek is reliable.
 */
import { workSize } from '../engine/signature'
import type { EngineClient } from '../worker/client'
import type { GrabbedImage, GrabItem, CropPlan } from '../worker/protocol'

export class PlaybackError extends Error {}

/** Playback speed while sampling. 4× keeps up with every frame we need (5 per second of video). */
const RATE = 4

const canPlayScan = () => typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype

interface PlayHooks {
  isCancelled: () => boolean
  pauseGate: () => Promise<void> | null
}

function createElement(url: string): HTMLVideoElement {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.crossOrigin = 'anonymous'
  // Kept in the page (1 px, invisible): browsers may suspend the decoder of a
  // paused video that isn't in the document.
  v.setAttribute('aria-hidden', 'true')
  v.tabIndex = -1
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' })
  document.body.appendChild(v)
  v.src = url
  return v
}

function loaded(v: HTMLVideoElement): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (v.readyState >= 2) return resolve()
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
}

function release(v: HTMLVideoElement) {
  v.pause()
  v.removeAttribute('src')
  v.load()
  v.remove()
}

/** Seek and wait for it; false when the seek doesn't complete in time. */
function seekTo(v: HTMLVideoElement, t: number, timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const d = Number.isFinite(v.duration) ? v.duration : t
    const target = Math.max(0, Math.min(d - 0.001, t))
    if (Math.abs(v.currentTime - target) < 1e-4 && v.readyState >= 2) return resolve(true)
    const timer = setTimeout(() => done(false), timeoutMs)
    function done(ok: boolean) {
      clearTimeout(timer)
      v.removeEventListener('seeked', onSeeked)
      resolve(ok)
    }
    const onSeeked = () => done(true)
    v.addEventListener('seeked', onSeeked)
    v.currentTime = target
  })
}

/**
 * Play `v` from where it is and call `onFrame` with each presented frame's
 * media time until it returns true or the video ends. Pauses while the app is
 * paused or the tab is hidden (frame callbacks stop in background tabs).
 */
function play(v: HTMLVideoElement, onFrame: (mediaTime: number) => boolean | void, hooks: PlayHooks): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let finished = false
    let holding = false
    let lastFrame = performance.now()
    const finish = (err?: unknown) => {
      if (finished) return
      finished = true
      clearInterval(watchdog)
      document.removeEventListener('visibilitychange', onVisibility)
      v.onended = null
      v.pause()
      if (err) reject(err)
      else resolve()
    }
    const resume = () => {
      if (finished || holding || document.hidden) return
      lastFrame = performance.now()
      v.play().catch((e) => {
        // A pause() of ours interrupting play() is not a failure.
        if ((e as DOMException)?.name !== 'AbortError') finish(new PlaybackError(`Playback failed: ${(e as Error).message}`))
      })
    }
    const onVisibility = () => {
      if (document.hidden) v.pause()
      else resume()
    }
    const onVideoFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (finished) return
      lastFrame = performance.now()
      if (hooks.isCancelled()) return finish()
      if (onFrame(meta.mediaTime)) return finish()
      v.requestVideoFrameCallback(onVideoFrame)
      const gate = hooks.pauseGate()
      if (gate) {
        holding = true
        v.pause()
        void gate.then(() => {
          holding = false
          resume()
        })
      }
    }
    const watchdog = setInterval(() => {
      if (holding || document.hidden) lastFrame = performance.now()
      else if (performance.now() - lastFrame > 15000) finish(new PlaybackError('Playback stalled'))
    }, 1000)
    v.onended = () => finish()
    v.playbackRate = RATE
    document.addEventListener('visibilitychange', onVisibility)
    v.requestVideoFrameCallback(onVideoFrame)
    resume()
  })
}

export class VideoElementSource {
  readonly video: HTMLVideoElement
  private url: string

  private constructor(file: File) {
    this.url = URL.createObjectURL(file)
    this.video = createElement(this.url)
  }

  static async open(file: File): Promise<VideoElementSource> {
    const s = new VideoElementSource(file)
    try {
      await loaded(s.video)
    } catch (e) {
      s.dispose()
      throw e
    }
    if (!s.video.videoWidth || !s.video.videoHeight) {
      s.dispose()
      throw new PlaybackError('No video track could be decoded')
    }
    return s
  }

  get duration(): number {
    const d = this.video.duration
    return Number.isFinite(d) ? d : 0
  }

  /** A fresh element positioned at `t` (playing up to it if its seek stalls). */
  private async elementAt(t: number, hooks: PlayHooks): Promise<HTMLVideoElement> {
    const v = createElement(this.url)
    try {
      await loaded(v)
      if (t <= 0.05 || (await seekTo(v, t, 3000))) return v
    } catch (e) {
      release(v)
      throw e
    }
    release(v)
    const w = createElement(this.url)
    try {
      await loaded(w)
      await play(w, (mt) => mt + 0.05 >= t, hooks)
      return w
    } catch (e) {
      release(w)
      throw e
    }
  }

  async poster(): Promise<Blob> {
    const t = Math.min(1, this.duration * 0.1)
    // A fresh element: in Chrome the seek below may leave it unable to seek again.
    const v = canPlayScan() ? createElement(this.url) : this.video
    try {
      await loaded(v)
      await seekTo(v, t)
      const w = Math.min(960, v.videoWidth)
      const h = Math.round((w * v.videoHeight) / v.videoWidth)
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d')!.drawImage(v, 0, 0, w, h)
      return await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85))
    } finally {
      if (v !== this.video) release(v)
    }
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

    if (!canPlayScan()) {
      for (let i = 0; i < total; i++) {
        if (hooks.isCancelled()) break
        const gate = hooks.pauseGate()
        if (gate) await gate
        const t = i / eff
        await seekTo(this.video, t)
        const bmp = await createImageBitmap(this.video, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
        client.feed(t, bmp, i + 1, total)
        hooks.onProgress(i + 1, total)
      }
      return client.endFeed()
    }

    const v = createElement(this.url)
    try {
      await loaded(v)
      let next = 0
      let done = 0
      // Bitmaps are created at once (they snapshot the current frame) and fed in order.
      let chain = Promise.resolve()
      await play(
        v,
        (mt) => {
          if (mt + 1e-3 < next) return
          while (next <= mt + 1e-3) next += 1 / eff
          const k = Math.min(total, ++done)
          const bitmap = createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
          chain = chain.then(async () => {
            client.feed(mt, await bitmap, k, total)
            hooks.onProgress(k, total)
          })
        },
        hooks,
      )
      await chain
      if (!done && !hooks.isCancelled()) throw new PlaybackError('The video produced no frames')
    } finally {
      release(v)
    }
    return client.endFeed()
  }

  async grab(items: GrabItem[], client: EngineClient, crop: CropPlan, onImage: (img: GrabbedImage | null, key: string) => void, isCancelled: () => boolean) {
    const hooks: PlayHooks = { isCancelled, pauseGate: () => null }
    for (const it of items) {
      if (isCancelled()) return
      const times = [...it.times].sort((a, b) => a - b)
      if (!times.length) {
        onImage(null, it.key)
        continue
      }
      const frames: Array<{ t: number; bitmap: ImageBitmap }> = []
      if (!canPlayScan()) {
        for (const t of times) {
          await seekTo(this.video, t)
          frames.push({ t, bitmap: await createImageBitmap(this.video) })
        }
      } else {
        // One fresh element per slide: seek once to its first candidate, then play through the rest.
        const v = await this.elementAt(times[0], hooks)
        try {
          const shots: Array<Promise<{ t: number; bitmap: ImageBitmap }>> = []
          let i = 0
          const take = (mt: number) => {
            while (i < times.length && times[i] <= mt + 0.02) {
              i++
              shots.push(createImageBitmap(v).then((bitmap) => ({ t: mt, bitmap })))
            }
            return i >= times.length
          }
          if (!take(v.currentTime)) await play(v, take, hooks)
          frames.push(...(await Promise.all(shots)))
        } finally {
          release(v)
        }
      }
      if (isCancelled()) {
        frames.forEach((f) => f.bitmap.close())
        return
      }
      onImage(frames.length ? await client.encode(it.key, frames, crop, it.box) : null, it.key)
    }
  }

  dispose() {
    release(this.video)
    URL.revokeObjectURL(this.url)
  }
}
