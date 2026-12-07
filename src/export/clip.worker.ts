/// <reference lib="webworker" />
/**
 * Exports one video clip from the source file: finds the exact cut frames
 * around the approximate boundaries, then trims, crops and re-encodes it
 * (H.264 in MP4 where the browser can encode it, else VP9 in WebM), keeping
 * the sound. Encoding uses the GPU's video encoder when there is one.
 */
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type InputVideoTrack,
} from 'mediabunny'

declare const self: DedicatedWorkerGlobalScope

export interface ClipRequest {
  type: 'clip'
  id: number
  file: File
  /** Approximate start/end (s), from 5-per-second sampling. */
  start: number
  end: number
  /** Region to keep, in display pixels (null = whole frame). */
  crop: { x: number; y: number; w: number; h: number } | null
  /** Decoder/encoder preference (testing hook; the default is chosen below). */
  accel?: 'no-preference' | 'prefer-hardware' | 'prefer-software'
}

export type ClipResponse =
  | { type: 'progress'; id: number; p: number }
  | { type: 'done'; id: number; blob: Blob; ext: string; start: number; end: number }
  | { type: 'error'; id: number; message: string }

const post = (m: ClipResponse) => self.postMessage(m)

/**
 * The frame where the picture changes abruptly within `approx ± 0.45 s`: the
 * cut. Returns its timestamp, or null when there is no clear cut (a fade).
 */
async function findCut(track: InputVideoTrack, approx: number): Promise<number | null> {
  const W = 64
  const H = 36
  const sink = new CanvasSink(track, { width: W, height: H, fit: 'fill' })
  let prev: Float32Array | null = null
  const diffs: Array<{ t: number; d: number }> = []
  for await (const wc of sink.canvases(Math.max(0, approx - 0.45), approx + 0.45)) {
    const ctx = (wc.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true })!
    const px = ctx.getImageData(0, 0, W, H).data
    const luma = new Float32Array(W * H)
    for (let i = 0, p = 0; i < luma.length; i++, p += 4) luma[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]
    if (prev) {
      let d = 0
      for (let i = 0; i < luma.length; i++) d += Math.abs(luma[i] - prev[i])
      diffs.push({ t: wc.timestamp, d: d / luma.length })
    }
    prev = luma
  }
  if (!diffs.length) return null
  const best = diffs.reduce((a, b) => (b.d > a.d ? b : a))
  const typical = [...diffs].sort((a, b) => a.d - b.d)[diffs.length >> 1].d
  return best.d > Math.max(8, 3 * typical) ? best.t : null
}

async function exportClip(m: ClipRequest) {
  const input = new Input({ source: new BlobSource(m.file), formats: ALL_FORMATS })
  try {
    const video = await input.getPrimaryVideoTrack()
    if (!video) throw new Error('No video track')
    const audio = await input.getPrimaryAudioTrack()
    const start = (await findCut(video, m.start)) ?? m.start
    const end = (await findCut(video, m.end)) ?? m.end
    post({ type: 'progress', id: m.id, p: 0.05 })

    const fw = video.displayWidth
    const fh = video.displayHeight
    // Encoders want even dimensions.
    const crop = m.crop && (m.crop.w < fw || m.crop.h < fh) ? { left: m.crop.x, top: m.crop.y, width: m.crop.w & ~1, height: m.crop.h & ~1 } : undefined
    const w = crop?.width ?? fw & ~1
    const h = crop?.height ?? fh & ~1
    const vcodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1', 'vp8'], { width: w, height: h })
    if (!vcodec) throw new Error('This browser can’t encode video')
    const mp4 = vcodec === 'avc'
    const format = mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat()
    const acodec = audio ? await getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis']) : null
    const target = new BufferTarget()
    const output = new Output({ format, target })
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      trim: { start, end },
      video: { crop, codec: vcodec, quality: QUALITY_HIGH, forceTranscode: true, keyFrameInterval: 2, hardwareAcceleration: m.accel ?? 'no-preference' },
      audio: acodec ? { codec: acodec } : { discard: true },
      showWarnings: false,
    })
    if (!conversion.isValid) throw new Error('This clip can’t be converted in this browser')
    conversion.onProgress = (p) => post({ type: 'progress', id: m.id, p: 0.05 + 0.95 * p })
    await conversion.execute()
    const blob = new Blob([target.buffer!], { type: format.mimeType })
    post({ type: 'done', id: m.id, blob, ext: format.fileExtension.replace(/^\./, ''), start, end })
  } finally {
    input.dispose()
  }
}

self.onmessage = (e: MessageEvent<ClipRequest>) => {
  const m = e.data
  exportClip(m).catch((err) => post({ type: 'error', id: m.id, message: err instanceof Error ? err.message : String(err) }))
}
