/// <reference lib="webworker" />
/**
 * The engine worker: demuxing, decoding, signature extraction, analysis and
 * full-resolution frame capture, all off the main thread.
 */
import { detectBars, type Rect } from '../engine/crop'
import { frameDiff } from '../engine/diff'
import { computeSignature, isBlank, laplacianVariance, rgbaToLuma, SignatureStream, workSize, type Signature } from '../engine/signature'
import { analyze, analyzeRuns } from '../engine/slides'
import { Mp4Error, openMp4, type Mp4Video } from '../decode/mp4'
import { decoderSetup, grabMp4, isDecodable, scanMp4 } from '../decode/webcodecs'
import type { CropPlan, FromWorker, GrabbedImage, GrabItem, ToWorker, VideoMeta } from './protocol'
import { locateContent, type Box } from '../engine/content'
import { areaDownscale } from '../engine/resize'

declare const self: DedicatedWorkerGlobalScope

const MAX_SAMPLES = 12_000

let file: File | null = null
let mp4: Mp4Video | null = null
let duration = 0
let stream = new SignatureStream()
let paused = false
let cancelled = false
let resumeWaiters: Array<() => void> = []

// Pass-1 working canvas (aspect-correct, 256 px wide), read back every sample.
let work: OffscreenCanvas | null = null
let workCtx: OffscreenCanvasRenderingContext2D | null = null

// Live preview state.
let liveId = 0
let lastLive: Signature | null = null

// Pass 1 decodes every frame anyway, so for each still stretch it keeps the
// stretch's *latest* full-resolution frame (encoders keep refining a still
// picture for a second or so after a cut, so the last frame is the sharpest).
// Pass 2 then needs no decoding for still slides. Kept as bitmaps up to a
// budget, then as PNG blobs (which the browser can page out), then dropped
// (those slides are decoded again, as before).
const BITMAP_BUDGET = 192 * 1024 * 1024
const BLOB_BUDGET = 768 * 1024 * 1024
interface Held {
  bitmap?: ImageBitmap
  blob?: Promise<Blob | null>
  w: number
  h: number
}
let held = new Map<number, Held>() // sample index → frame
let bitmapBytes = 0
let blobBytes = 0
let still: { idx: number; bitmap: ImageBitmap } | null = null
let holdCanvas: OffscreenCanvas | null = null

function releaseHeld() {
  held.forEach((h) => h.bitmap?.close())
  held = new Map()
  still?.bitmap.close()
  still = null
  bitmapBytes = blobBytes = 0
}

/** Called for every pass-1 sample (after ingest): track the latest frame of the current still stretch. */
function trackStill(frame: VideoFrame) {
  const idx = stream.sigs.length - 1
  if (stream.stableCount === 0) {
    if (still) stash(still)
    still = null
    return
  }
  const w = frame.displayWidth
  const h = frame.displayHeight
  if (!holdCanvas || holdCanvas.width !== w || holdCanvas.height !== h) holdCanvas = new OffscreenCanvas(w, h)
  // CPU-backed: these frames are read back in pass 2.
  holdCanvas.getContext('2d', { alpha: false, willReadFrequently: true })!.drawImage(frame, 0, 0, w, h)
  still?.bitmap.close()
  still = { idx, bitmap: holdCanvas.transferToImageBitmap() }
}

function stash(s: { idx: number; bitmap: ImageBitmap }) {
  const { width: w, height: h } = s.bitmap
  const bytes = w * h * 4
  if (bitmapBytes + bytes <= BITMAP_BUDGET) {
    bitmapBytes += bytes
    held.set(s.idx, { bitmap: s.bitmap, w, h })
    return
  }
  if (blobBytes + bytes / 3 > BLOB_BUDGET) {
    s.bitmap.close()
    return
  }
  const c = new OffscreenCanvas(w, h)
  c.getContext('2d')!.drawImage(s.bitmap, 0, 0)
  s.bitmap.close()
  blobBytes += bytes / 3 // a rough PNG size until it is known
  const blob = c.convertToBlob({ type: 'image/png' }).then(
    (b) => {
      blobBytes += b.size - bytes / 3
      return b
    },
    () => null,
  )
  held.set(s.idx, { blob, w, h })
}

/** A held frame as a bitmap (the caller closes it when it came from a blob). */
async function heldBitmap(hf: Held): Promise<{ bitmap: ImageBitmap; owned: boolean } | null> {
  if (hf.bitmap) return { bitmap: hf.bitmap, owned: false }
  const b = await hf.blob
  return b ? { bitmap: await createImageBitmap(b), owned: true } : null
}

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

const similar = (a: Signature, b: Signature) => frameDiff(a, b) < 0.04

// Full-size copy of the current sample, read back to be scaled down in JS.
let full: OffscreenCanvas | null = null
let fullCtx: OffscreenCanvasRenderingContext2D | null = null

/** Draws a source (sw×sh) into the working canvas and appends its signature. */
function ingest(source: CanvasImageSource, sw: number, sh: number, t: number) {
  const ctx = workCtx!
  const { width: w, height: h } = work!
  let img: ImageData
  if (sw <= w * 1.5) {
    ctx.drawImage(source, 0, 0, w, h)
    img = ctx.getImageData(0, 0, w, h)
  } else {
    // Copying the frame at full size is cheap; the browser's smoothed
    // downscale on the CPU is not (see areaDownscale).
    if (!full || full.width !== sw || full.height !== sh) {
      full = new OffscreenCanvas(sw, sh)
      fullCtx = full.getContext('2d', { willReadFrequently: true, alpha: false })!
    }
    fullCtx!.drawImage(source, 0, 0, sw, sh)
    img = new ImageData(w, h)
    areaDownscale(fullCtx!.getImageData(0, 0, sw, sh).data, sw, sh, img.data, w, h)
    ctx.putImageData(img, 0, 0) // for live previews
  }
  const sig = stream.push(img.data, w, h, t, similar)

  // Provisional "slide found" previews while scanning.
  if (stream.stableCount === 2 && !isBlank(sig) && (!lastLive || frameDiff(lastLive, sig) > 0.15)) {
    lastLive = sig
    const id = ++liveId
    work!.convertToBlob({ type: 'image/jpeg', quality: 0.82 }).then((blob) => post({ type: 'live', thumb: { id, t, blob } }))
  }
}

function resetScanState() {
  releaseHeld()
  stream = new SignatureStream()
  lastLive = null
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
  /** Full-resolution frame. */
  bitmap: ImageBitmap
  w: number
  h: number
  /** Crop settings and the slide's measured content box, for the final crop. */
  plan: CropPlan
  box?: Box | null
}

interface Evaluated extends Best {
  /** Pass-1 style signature of the frame (for validating substitute candidates). */
  sig: Signature
}

/** Candidates are compared on a copy this wide: cheap to read back, plenty to rank sharpness. */
const EVAL_W = 640

/** Where to crop a frame (null = keep it whole). */
function cropRect(data: ArrayLike<number>, w: number, h: number, plan: CropPlan, box?: Box | null): Rect | null {
  if (!plan.enabled) return null
  if (plan.content) {
    const r = locateContent(data, w, h, { box, layout: plan.layout })
    if (r) return r
  }
  const r = detectBars(rgbaToLuma(data, w, h), w, h)
  return r.w !== w || r.h !== h ? r : null
}

/**
 * Rank a candidate: sharpness inside the content area (so bars don't dilute
 * it) and a pass-1 signature to check it really shows the slide. Works on a
 * reduced copy; the precise crop happens once, for the winner, in finish().
 */
function evaluate(source: CanvasImageSource, w: number, h: number, t: number, plan: CropPlan, box?: Box | null): Evaluated {
  // CPU-backed canvases throughout: everything here is read back (see decoderSetup).
  const full = new OffscreenCanvas(w, h)
  full.getContext('2d', { alpha: false, willReadFrequently: true })!.drawImage(source, 0, 0, w, h)
  const sw = Math.min(w, EVAL_W)
  const sh = Math.max(1, Math.round((sw * h) / w))
  const small = new OffscreenCanvas(sw, sh)
  const sctx = small.getContext('2d', { willReadFrequently: true, alpha: false })!
  sctx.drawImage(full, 0, 0, sw, sh)
  const data = sctx.getImageData(0, 0, sw, sh).data
  const luma = rgbaToLuma(data, sw, sh)
  const rect = cropRect(data, sw, sh, plan, box)
  let sharp: number
  if (rect) {
    const sub = new Float32Array(rect.w * rect.h)
    for (let y = 0; y < rect.h; y++) sub.set(luma.subarray((rect.y + y) * sw + rect.x, (rect.y + y) * sw + rect.x + rect.w), y * rect.w)
    sharp = laplacianVariance(sub, rect.w, rect.h)
  } else sharp = laplacianVariance(luma, sw, sh)
  ensureWork(w, h)
  workCtx!.drawImage(small, 0, 0, work!.width, work!.height)
  const sig = computeSignature(workCtx!.getImageData(0, 0, work!.width, work!.height).data, work!.width, work!.height, t)
  return { t, sharp, bitmap: full.transferToImageBitmap(), w, h, plan, box, sig }
}

async function finish(id: number, key: string, best: Best) {
  // Precise crop on the full-resolution winner.
  const src = new OffscreenCanvas(best.w, best.h)
  const sctx = src.getContext('2d', { willReadFrequently: true, alpha: false })!
  sctx.drawImage(best.bitmap, 0, 0)
  best.bitmap.close()
  const crop = best.plan.enabled ? cropRect(sctx.getImageData(0, 0, best.w, best.h).data, best.w, best.h, best.plan, best.box) : null
  const cw = crop?.w ?? best.w
  const ch = crop?.h ?? best.h
  const out = new OffscreenCanvas(cw, ch)
  out.getContext('2d')!.drawImage(src, crop?.x ?? 0, crop?.y ?? 0, cw, ch, 0, 0, cw, ch)
  const blob = await out.convertToBlob({ type: 'image/png' })
  const TW = Math.min(640, cw)
  const TH = Math.max(1, Math.round((TW * ch) / cw))
  const tc = new OffscreenCanvas(TW, TH)
  const tctx = tc.getContext('2d')!
  tctx.imageSmoothingQuality = 'high'
  tctx.drawImage(out, 0, 0, TW, TH)
  const thumb = await encodeBlob(tc, 'image/webp', 0.86)
  const image: GrabbedImage = { key, t: best.t, blob, thumb, width: cw, height: ch, sharpness: best.sharp, crop }
  post({ type: 'grabbed', id, image })
}

/** How different a frame may be from the slide's representative and still show it. */
function tolerance(it: GrabItem): number {
  const sigs = stream.sigs
  const ref = it.ref !== undefined ? sigs[it.ref] : undefined
  const m = /^(\d+)-(\d+)$/.exec(it.key)
  if (!ref || !m) return Infinity
  const s0 = Number(m[1])
  const s1 = Math.min(sigs.length - 1, Number(m[2]))
  const step = Math.max(1, Math.floor((s1 - s0) / 16))
  let spread = 0
  for (let i = s0; i <= s1; i += step) spread = Math.max(spread, frameDiff(ref, sigs[i]))
  return Math.max(0.05, spread * 1.3)
}

async function grab(id: number, items: GrabItem[], crop: CropPlan) {
  if (!mp4 || !file) throw new Error('No video open')
  const byKey = new Map(items.map((it) => [it.key, it]))
  const best = new Map<string, Evaluated>()
  const done = new Set<string>()
  // PNG encoding overlaps with decoding instead of holding it up, a few at a
  // time: slides then arrive steadily (smooth progress) and only a handful of
  // full-resolution canvases exist at once.
  const finishing: Promise<void>[] = []
  let inFlight = 0
  const queue: Array<() => void> = []
  const complete = (key: string, b: Best) => {
    done.add(key)
    best.delete(key)
    finishing.push(
      (async () => {
        if (inFlight >= 3) await new Promise<void>((r) => queue.push(r))
        inFlight++
        try {
          await finish(id, key, b)
        } finally {
          inFlight--
          queue.shift()?.()
        }
      })(),
    )
  }

  // From pass 1: the latest frames of the slide's still stretches (no decoding).
  for (const it of items) {
    if (cancelled) return
    const m = /^(\d+)-(\d+)$/.exec(it.key)
    if (!m || it.motion) continue
    const ref = it.ref !== undefined ? stream.sigs[it.ref] : undefined
    const tol = tolerance(it)
    const idxs = [...held.keys()].filter((i) => i >= Number(m[1]) && i <= Number(m[2])).sort((a, b) => b - a).slice(0, 2)
    let pick: Evaluated | null = null
    for (const i of idxs) {
      const hb = await heldBitmap(held.get(i)!)
      if (!hb) continue
      const ev = evaluate(hb.bitmap, hb.bitmap.width, hb.bitmap.height, stream.sigs[i].t, crop, it.box)
      if (hb.owned) hb.bitmap.close()
      if ((!ref || frameDiff(ref, ev.sig) <= tol) && (!pick || ev.sharp > pick.sharp * 1.02)) {
        pick?.bitmap.close()
        pick = ev
      } else ev.bitmap.close()
    }
    if (pick) complete(it.key, pick)
    // Let queued encodes start while the next slides are evaluated.
    if (inFlight >= 3) await new Promise((r) => setTimeout(r, 0))
  }

  // The rest (moving slides, frames over the memory budget): decode the sharpest candidates.
  const owner = new Map<number, string[]>() // target time → keys
  const remaining = new Map<string, number>()
  for (const it of items) {
    if (done.has(it.key)) continue
    remaining.set(it.key, it.times.length)
    for (const t of it.times) owner.set(t, [...(owner.get(t) ?? []), it.key])
  }
  if (owner.size)
    await grabMp4(
      mp4,
      file,
      [...owner.keys()].sort((a, b) => a - b),
      async (t, frame) => {
        const keys = owner.get(t) ?? []
        const ev = evaluate(frame, frame.displayWidth, frame.displayHeight, t, crop, byKey.get(keys[0])?.box)
        for (let k = 0; k < keys.length; k++) {
          const key = keys[k]
          const candidate = k === 0 ? ev : { ...ev, bitmap: await createImageBitmap(ev.bitmap), box: byKey.get(key)?.box }
          const cur = best.get(key)
          if (!cur || candidate.sharp > cur.sharp * 1.02) {
            cur?.bitmap.close()
            best.set(key, candidate)
          } else candidate.bitmap.close()
          const left = (remaining.get(key) ?? 1) - 1
          remaining.set(key, left)
          if (left === 0 && best.has(key) && !done.has(key)) complete(key, best.get(key)!)
        }
      },
      () => cancelled,
    )
  // Keys whose candidates mapped onto fewer distinct frames.
  for (const [key, b] of [...best]) if (!done.has(key)) complete(key, b)
  await Promise.all(finishing)
  for (const it of items) if (!done.has(it.key)) post({ type: 'grabFailed', id, key: it.key, message: 'Frame not found' })
}

// ─── Message handling ───────────────────────────────────────────────────
// Errors that escape a handler (for example inside a decoder callback) are
// reported like any other, rather than surfacing as an anonymous crash.
const report = (err: unknown) => {
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  // Decoder failures (the codec or the stream) as opposed to bugs or exhausted memory.
  const decoder = err instanceof DOMException && ['EncodingError', 'NotSupportedError', 'DataError', 'OperationError'].includes(err.name)
  const code = err instanceof Mp4Error ? err.code : decoder || /decod/i.test(message) ? 'decode' : 'internal'
  post({ type: 'error', message, code })
}
self.addEventListener('error', (e) => {
  e.preventDefault()
  report(e.error ?? e.message)
})
self.addEventListener('unhandledrejection', (e) => {
  e.preventDefault()
  report(e.reason)
})

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  try {
    switch (msg.type) {
      case 'open': {
        releaseHeld()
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
          const setup = await decoderSetup(v.config)
          v.config = setup.config
          meta.hardwareDecode = setup.hardware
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
            ingest(frame, frame.displayWidth, frame.displayHeight, t)
            trackStill(frame)
          },
          onProgress: (done, total) => {
            const secs = (performance.now() - started) / 1000
            post({ type: 'progress', done, total, samples: stream.sigs.length, decodeFps: secs > 0 ? done / secs : 0 })
          },
          isCancelled: () => cancelled,
          pauseGate,
        })
        if (still) stash(still)
        still = null
        if (!cancelled) post({ type: 'scanned', samples: stream.sigs.length })
        break
      }
      case 'beginFeed': {
        resetScanState()
        duration = msg.duration
        break
      }
      case 'feed': {
        ensureWork(msg.bitmap.width, msg.bitmap.height)
        ingest(msg.bitmap, msg.bitmap.width, msg.bitmap.height, msg.t)
        msg.bitmap.close()
        break
      }
      case 'endFeed': {
        post({ type: 'scanned', samples: stream.sigs.length })
        break
      }
      case 'analyze': {
        const dur = duration || (stream.sigs.length ? stream.sigs[stream.sigs.length - 1].t : 0)
        post({ type: 'analyzed', id: msg.id, result: analyze(stream.sigs, msg.params, dur) })
        break
      }
      case 'derive': {
        const dur = duration || (stream.sigs.length ? stream.sigs[stream.sigs.length - 1].t : 0)
        post({ type: 'analyzed', id: msg.id, result: analyzeRuns(stream.sigs, msg.runs, msg.params, dur) })
        break
      }
      case 'grab': {
        cancelled = false
        await grab(msg.id, msg.items, msg.crop)
        post({ type: 'grabDone', id: msg.id })
        break
      }
      case 'encode': {
        let b: Best | null = null
        for (const f of msg.frames) {
          const ev = evaluate(f.bitmap, f.bitmap.width, f.bitmap.height, f.t, msg.crop, msg.box)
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
    report(err)
  }
}

post({ type: 'ready' })
