/// <reference lib="webworker" />
/**
 * The engine worker: demuxing, decoding, signature extraction, analysis and
 * full-resolution frame capture, all off the main thread.
 */
import { detectBars, type Rect } from '../engine/crop'
import { frameDiff } from '../engine/diff'
import { computeSignature, isBlank, laplacianVariance, rgbaToLuma, workSize, type Signature } from '../engine/signature'
import { analyze, analyzeRuns } from '../engine/slides'
import { Mp4Error, openMp4, type Mp4Video } from '../decode/mp4'
import { grabMp4, isDecodable, scanMp4 } from '../decode/webcodecs'
import type { FromWorker, GrabbedImage, GrabItem, ToWorker, VideoMeta } from './protocol'

declare const self: DedicatedWorkerGlobalScope

const MAX_SAMPLES = 12_000

let file: File | null = null
let mp4: Mp4Video | null = null
let duration = 0
let sigs: Signature[] = []
let paused = false
let cancelled = false
let resumeWaiters: Array<() => void> = []

// Pass-1 working canvas (aspect-correct, 256 px wide).
let work: OffscreenCanvas | null = null
let workCtx: OffscreenCanvasRenderingContext2D | null = null

// Live preview state.
let liveId = 0
let prevSig: Signature | null = null
let lastLive: Signature | null = null
let stable = 0

function post(msg: FromWorker) {
  self.postMessage(msg)
}

function ensureWork(w: number, h: number) {
  const s = workSize(w, h)
  if (!work || work.width !== s.w || work.height !== s.h) {
    work = new OffscreenCanvas(s.w, s.h)
    workCtx = work.getContext('2d', { willReadFrequently: true, alpha: false })!
    workCtx.imageSmoothingQuality = 'medium'
  }
}

function pauseGate(): Promise<void> | null {
  if (!paused || cancelled) return null
  return new Promise((r) => resumeWaiters.push(r))
}

/** Draws a source into the working canvas and appends its signature. */
function ingest(source: CanvasImageSource, t: number) {
  const ctx = workCtx!
  const { width: w, height: h } = work!
  ctx.drawImage(source, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const sig = computeSignature(img.data, w, h, t)
  sigs.push(sig)

  // Provisional "slide found" previews while scanning.
  if (prevSig && frameDiff(prevSig, sig) < 0.04) stable++
  else stable = 0
  prevSig = sig
  if (stable === 2 && !isBlank(sig) && (!lastLive || frameDiff(lastLive, sig) > 0.15)) {
    lastLive = sig
    const id = ++liveId
    work!.convertToBlob({ type: 'image/jpeg', quality: 0.82 }).then((blob) => post({ type: 'live', thumb: { id, t, blob } }))
  }
}

function resetScanState() {
  sigs = []
  prevSig = lastLive = null
  stable = 0
  liveId = 0
  paused = false
  cancelled = false
}

async function encodeBlob(canvas: OffscreenCanvas, type: string, quality?: number): Promise<Blob> {
  const b = await canvas.convertToBlob({ type, quality })
  if (b.type !== type && type === 'image/webp') return canvas.convertToBlob({ type: 'image/jpeg', quality })
  return b
}

async function posterFrom(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const W = Math.min(960, w)
  const H = Math.round((W * h) / w)
  const c = new OffscreenCanvas(W, H)
  c.getContext('2d')!.drawImage(source, 0, 0, W, H)
  return encodeBlob(c, 'image/webp', 0.85)
}

// ─── Pass 2: candidate evaluation + encoding ─────────────────────────────
interface Best {
  t: number
  sharp: number
  bitmap: ImageBitmap
  crop: Rect | null
  w: number
  h: number
}

async function evaluate(source: CanvasImageSource, w: number, h: number, t: number, smartCrop: boolean): Promise<Best> {
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d', { willReadFrequently: true, alpha: false })!
  ctx.drawImage(source, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const luma = rgbaToLuma(data, w, h)
  let crop: Rect | null = null
  if (smartCrop) {
    const r = detectBars(luma, w, h)
    if (r.w !== w || r.h !== h) crop = r
  }
  // Sharpness measured inside the content area so bars don't dilute it.
  let sharp: number
  if (crop) {
    const sub = new Float32Array(crop.w * crop.h)
    for (let y = 0; y < crop.h; y++) sub.set(luma.subarray((crop.y + y) * w + crop.x, (crop.y + y) * w + crop.x + crop.w), y * crop.w)
    sharp = laplacianVariance(sub, crop.w, crop.h)
  } else sharp = laplacianVariance(luma, w, h)
  return { t, sharp, bitmap: c.transferToImageBitmap(), crop, w, h }
}

async function finish(id: number, key: string, best: Best) {
  const cw = best.crop?.w ?? best.w
  const ch = best.crop?.h ?? best.h
  const out = new OffscreenCanvas(cw, ch)
  out.getContext('2d')!.drawImage(best.bitmap, best.crop?.x ?? 0, best.crop?.y ?? 0, cw, ch, 0, 0, cw, ch)
  const blob = await out.convertToBlob({ type: 'image/png' })
  const TW = Math.min(640, cw)
  const TH = Math.max(1, Math.round((TW * ch) / cw))
  const tc = new OffscreenCanvas(TW, TH)
  const tctx = tc.getContext('2d')!
  tctx.imageSmoothingQuality = 'high'
  tctx.drawImage(out, 0, 0, TW, TH)
  const thumb = await encodeBlob(tc, 'image/webp', 0.86)
  best.bitmap.close()
  const image: GrabbedImage = { key, t: best.t, blob, thumb, width: cw, height: ch, sharpness: best.sharp, crop: best.crop }
  post({ type: 'grabbed', id, image })
}

async function grab(id: number, items: GrabItem[], smartCrop: boolean) {
  if (!mp4 || !file) throw new Error('No video open')
  const owner = new Map<number, string[]>() // target time → keys
  const remaining = new Map<string, number>()
  const best = new Map<string, Best>()
  for (const it of items) {
    remaining.set(it.key, it.times.length)
    for (const t of it.times) owner.set(t, [...(owner.get(t) ?? []), it.key])
  }
  const done = new Set<string>()
  await grabMp4(
    mp4,
    file,
    [...owner.keys()].sort((a, b) => a - b),
    async (t, frame) => {
      const keys = owner.get(t) ?? []
      const ev = await evaluate(frame, frame.displayWidth, frame.displayHeight, t, smartCrop)
      for (let k = 0; k < keys.length; k++) {
        const key = keys[k]
        const cur = best.get(key)
        const candidate = k === 0 ? ev : { ...ev, bitmap: await createImageBitmap(ev.bitmap) }
        if (!cur || candidate.sharp > cur.sharp * 1.02) {
          cur?.bitmap.close()
          best.set(key, candidate)
        } else candidate.bitmap.close()
        const left = (remaining.get(key) ?? 1) - 1
        remaining.set(key, left)
        if (left === 0 && !done.has(key)) {
          done.add(key)
          await finish(id, key, best.get(key)!)
          best.delete(key)
        }
      }
    },
    () => cancelled,
  )
  // Keys whose candidates mapped onto fewer distinct frames.
  for (const [key, b] of best) if (!done.has(key)) await finish(id, key, b)
  for (const it of items) if (!done.has(it.key) && !best.has(it.key)) post({ type: 'grabFailed', id, key: it.key, message: 'Frame not found' })
}

// ─── Message handling ───────────────────────────────────────────────────
self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  try {
    switch (msg.type) {
      case 'open': {
        file = msg.file
        mp4 = null
        resetScanState()
        const base: Partial<VideoMeta> = { name: file.name, size: file.size, type: file.type }
        try {
          const v = await openMp4(file)
          duration = v.duration
          const meta: Partial<VideoMeta> = {
            ...base,
            duration: v.duration,
            width: v.width,
            height: v.height,
            fps: v.fps,
            codec: v.codec,
            bitrate: v.bitrate,
            container: v.info.brands?.includes('qt  ') ? 'QuickTime' : 'MP4',
          }
          if (!(await isDecodable(v.config))) {
            post({ type: 'opened', mode: 'video-element', meta, reason: `WebCodecs can’t decode ${v.codec} here` })
            return
          }
          mp4 = v
          let poster: Blob | undefined
          await grabMp4(v, file, [Math.min(1, v.duration * 0.1)], async (_t, frame) => {
            poster = await posterFrom(frame, frame.displayWidth, frame.displayHeight)
            meta.width = frame.displayWidth
            meta.height = frame.displayHeight
          })
          post({ type: 'opened', mode: 'webcodecs', meta: { ...meta, decoder: 'webcodecs' }, poster })
        } catch (err) {
          const reason = err instanceof Mp4Error ? err.message : String((err as Error)?.message ?? err)
          post({ type: 'opened', mode: 'video-element', meta: base, reason })
        }
        break
      }
      case 'scan': {
        if (!mp4 || !file) throw new Error('No video open')
        resetScanState()
        ensureWork(mp4.width, mp4.height)
        const fps = Math.max(1, Math.min(msg.fps, MAX_SAMPLES / Math.max(1, mp4.duration)))
        const started = performance.now()
        await scanMp4(mp4, file, 1 / fps, {
          onSample: (frame, t) => {
            if (work!.height !== workSize(frame.displayWidth, frame.displayHeight).h) ensureWork(frame.displayWidth, frame.displayHeight)
            ingest(frame, t)
          },
          onProgress: (done, total) => {
            const secs = (performance.now() - started) / 1000
            post({ type: 'progress', done, total, samples: sigs.length, decodeFps: secs > 0 ? done / secs : 0 })
          },
          isCancelled: () => cancelled,
          pauseGate,
        })
        if (!cancelled) post({ type: 'scanned', samples: sigs.length })
        break
      }
      case 'beginFeed': {
        resetScanState()
        duration = msg.duration
        break
      }
      case 'feed': {
        ensureWork(msg.bitmap.width, msg.bitmap.height)
        ingest(msg.bitmap, msg.t)
        msg.bitmap.close()
        break
      }
      case 'endFeed': {
        post({ type: 'scanned', samples: sigs.length })
        break
      }
      case 'analyze': {
        const dur = duration || (sigs.length ? sigs[sigs.length - 1].t : 0)
        post({ type: 'analyzed', id: msg.id, result: analyze(sigs, msg.params, dur) })
        break
      }
      case 'derive': {
        const dur = duration || (sigs.length ? sigs[sigs.length - 1].t : 0)
        post({ type: 'analyzed', id: msg.id, result: analyzeRuns(sigs, msg.runs, msg.params, dur) })
        break
      }
      case 'grab': {
        cancelled = false
        await grab(msg.id, msg.items, msg.smartCrop)
        post({ type: 'grabDone', id: msg.id })
        break
      }
      case 'encode': {
        let b: Best | null = null
        for (const f of msg.frames) {
          const ev = await evaluate(f.bitmap, f.bitmap.width, f.bitmap.height, f.t, msg.smartCrop)
          f.bitmap.close()
          if (!b || ev.sharp > b.sharp * 1.02) {
            b?.bitmap.close()
            b = ev
          } else ev.bitmap.close()
        }
        if (b) await finish(msg.id, msg.key, b)
        else post({ type: 'grabFailed', id: msg.id, key: msg.key, message: 'No frames' })
        break
      }
      case 'pause':
        paused = true
        break
      case 'resume':
        paused = false
        resumeWaiters.splice(0).forEach((r) => r())
        break
      case 'cancel':
        cancelled = true
        paused = false
        resumeWaiters.splice(0).forEach((r) => r())
        break
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    post({ type: 'error', message, code: err instanceof Mp4Error ? err.code : 'decode' })
  }
}

