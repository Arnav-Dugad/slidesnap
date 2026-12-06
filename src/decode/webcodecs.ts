/**
 * Frame-accurate decoding with WebCodecs. Runs inside the engine worker.
 */
import type { Mp4Video } from './mp4'
import { WindowedReader } from './mp4'

export async function isDecodable(config: VideoDecoderConfig): Promise<boolean> {
  if (typeof VideoDecoder === 'undefined') return false
  try {
    const r = await VideoDecoder.isConfigSupported(config)
    return !!r.supported
  } catch {
    return false
  }
}

/**
 * The decoder setup to use: software decoding where the browser has it.
 *
 * Every sampled frame is read back as pixels. A hardware-decoded frame lives
 * on the GPU, and each read-back waits on a GPU round trip: measured at about
 * 90 ms per frame in Chrome on Windows, which made the scan five times slower
 * than decoding itself. Software-decoded frames are already in memory. Codecs
 * with no software decoder (HEVC on many PCs) still use the hardware.
 */
export async function decoderSetup(config: VideoDecoderConfig): Promise<{ config: VideoDecoderConfig; hardware: boolean }> {
  const software: VideoDecoderConfig = { ...config, hardwareAcceleration: 'prefer-software' }
  if (await isDecodable(software)) return { config: software, hardware: false }
  return { config, hardware: true }
}

function tsUs(v: Mp4Video, cts: number): number {
  return Math.round(((cts - v.ctsOrigin) * 1e6) / v.timescale)
}

function chunkFor(v: Mp4Video, i: number, data: Uint8Array): EncodedVideoChunk {
  const s = v.samples[i]
  return new EncodedVideoChunk({
    type: s.is_sync ? 'key' : 'delta',
    timestamp: tsUs(v, s.cts),
    duration: Math.round((s.duration * 1e6) / v.timescale),
    data,
  })
}

/**
 * Wait until the decoder's queue is back under `max`. The feeding loop must
 * not run ahead of a slow (software) decoder: the queue would then grow
 * without bound, holding the whole compressed video in memory, and progress
 * would stall. The timer only guards against a missed `dequeue` event; the
 * queue size is re-checked every time.
 */
async function backpressure(decoder: VideoDecoder, max = 12): Promise<void> {
  while (decoder.state === 'configured' && decoder.decodeQueueSize > max) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        decoder.removeEventListener('dequeue', done)
        resolve()
      }
      const timer = setTimeout(done, 50)
      decoder.addEventListener('dequeue', done)
    })
  }
}

export interface ScanHooks {
  /** Sampled frame (do NOT close it; the scanner does). */
  onSample: (frame: VideoFrame, tSec: number) => void
  onProgress: (decodedSamples: number, totalSamples: number) => void
  isCancelled: () => boolean
  pauseGate: () => Promise<void> | null
}

/**
 * Pass 1: decode the whole track sequentially and hand every frame whose
 * timestamp crosses the next sampling instant to `onSample`. All other frames
 * are released immediately so memory stays flat regardless of file size.
 */
export async function scanMp4(v: Mp4Video, file: File, intervalSec: number, hooks: ScanHooks): Promise<void> {
  const reader = new WindowedReader(file)
  let nextT = 0
  let error: unknown = null
  let outputs = 0
  const intervalUs = intervalSec * 1e6
  const decoder = new VideoDecoder({
    output: (frame) => {
      outputs++
      try {
        if (frame.timestamp >= nextT - 1000 && !error) {
          hooks.onSample(frame, frame.timestamp / 1e6)
          while (nextT <= frame.timestamp + 1000) nextT += intervalUs
        }
      } catch (e) {
        // Thrown here it would escape the decoder; the feeding loop rethrows it.
        error ??= e
      } finally {
        frame.close()
      }
    },
    error: (e) => (error = e),
  })
  decoder.configure(v.config)
  let lastProgress = 0
  try {
    for (let i = 0; i < v.samples.length; i++) {
      if (error) throw error
      if (hooks.isCancelled()) return
      const gate = hooks.pauseGate()
      if (gate) await gate
      const s = v.samples[i]
      const data = await reader.read(s.offset, s.size)
      decoder.decode(chunkFor(v, i, data))
      await backpressure(decoder)
      const now = performance.now()
      if (now - lastProgress > 120) {
        lastProgress = now
        // Frames actually decoded, not merely queued.
        hooks.onProgress(outputs, v.samples.length)
      }
    }
    await decoder.flush()
    if (error) throw error
    if (outputs === 0) throw new Error('The decoder produced no frames')
    hooks.onProgress(v.samples.length, v.samples.length)
  } finally {
    if (decoder.state !== 'closed') decoder.close()
    reader.release()
  }
}

/**
 * Pass 2: decode exactly the frames nearest to `targets` (seconds). Only the
 * GOPs that contain a target are decoded, starting from their keyframe.
 */
export async function grabMp4(
  v: Mp4Video,
  file: File,
  targets: number[],
  onFrame: (targetSec: number, frame: VideoFrame) => Promise<void> | void,
  isCancelled: () => boolean = () => false,
): Promise<void> {
  if (!targets.length) return
  const n = v.samples.length
  // Presentation order index.
  const byCts = Array.from({ length: n }, (_, i) => i).sort((a, b) => v.samples[a].cts - v.samples[b].cts)
  const ctsSorted = byCts.map((i) => tsUs(v, v.samples[i].cts))
  const nearest = (tUs: number) => {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (ctsSorted[mid] < tUs) lo = mid + 1
      else hi = mid
    }
    if (lo > 0 && Math.abs(ctsSorted[lo - 1] - tUs) <= Math.abs(ctsSorted[lo] - tUs)) lo--
    return byCts[lo] // decode index
  }
  // Group targets by the keyframe they depend on.
  const groups = new Map<number, { end: number; wants: Map<number, number[]> }>()
  for (const t of targets) {
    const di = nearest(Math.round(t * 1e6))
    let k = di
    while (k > 0 && !v.samples[k].is_sync) k--
    const g = groups.get(k) ?? { end: k, wants: new Map() }
    g.end = Math.max(g.end, di)
    const ts = tsUs(v, v.samples[di].cts)
    g.wants.set(ts, [...(g.wants.get(ts) ?? []), t])
    groups.set(k, g)
  }

  const reader = new WindowedReader(file, 4 * 1024 * 1024)
  let error: unknown = null
  // Wanted presentation timestamps across all groups (they are unique), so
  // groups can be decoded back to back with a single flush at the end:
  // flushing after every group costs a full decoder round-trip each time.
  const wants = new Map<number, number[]>()
  for (const g of groups.values()) for (const [ts, t] of g.wants) wants.set(ts, [...(wants.get(ts) ?? []), ...t])
  const pending: Promise<void>[] = []
  const decoder = new VideoDecoder({
    output: (frame) => {
      const ts = wants.get(frame.timestamp)
      if (!ts) {
        frame.close()
        return
      }
      wants.delete(frame.timestamp)
      // Clone per extra target so each consumer owns (and closes) its frame.
      ts.forEach((t, idx) => {
        let f: VideoFrame | null = null
        try {
          f = idx === ts.length - 1 ? frame : frame.clone()
          const own = f
          pending.push(
            Promise.resolve(onFrame(t, own))
              .catch((e) => void (error ??= e))
              .finally(() => own.close()),
          )
        } catch (e) {
          // A failed clone leaves the frame to the last target; a synchronous
          // throw from onFrame leaves its frame unclosed.
          error ??= e
          f?.close()
        }
      })
    },
    error: (e) => (error = e),
  })
  decoder.configure(v.config)
  try {
    for (const [start, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      if (isCancelled()) return
      for (let i = start; i <= g.end; i++) {
        if (error) throw error
        const s = v.samples[i]
        decoder.decode(chunkFor(v, i, await reader.read(s.offset, s.size)))
        await backpressure(decoder)
      }
      // Keep the number of frames being processed bounded.
      if (pending.length >= 6) await Promise.all(pending.splice(0))
    }
    await decoder.flush()
    await Promise.all(pending.splice(0))
    if (error) throw error
  } finally {
    if (decoder.state !== 'closed') decoder.close()
    reader.release()
  }
}
