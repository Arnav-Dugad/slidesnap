import { detectContent, toBox, type Box } from './content'

/**
 * Per-frame signature: a tiny, robust fingerprint computed from a downscaled frame.
 * Everything downstream (difference scores, segmentation, hashing) works on these,
 * so re-tuning never needs to touch the video again.
 */

export const SIG_W = 64
export const SIG_H = 36
export const SIG_N = SIG_W * SIG_H
/** Width of the working canvas frames are drawn to during pass 1. */
export const WORK_W = 256
export const HIST_BINS = 64 // 4×4×4 RGB
/** Fine edge map: 128×72, bit-packed 4 words per row. */
export const FINE_W = 128
export const FINE_H = 72
export const FINE_WPR = FINE_W / 32
export const FINE_N = FINE_W * FINE_H

export interface Signature {
  /** Presentation time in seconds. */
  t: number
  /** 64×36 luma, area-averaged. */
  gray: Uint8Array
  /** Normalised 4×4×4 RGB histogram. */
  hist: Float32Array
  /** 128×72 binary Sobel edge map, bit-packed (FINE_WPR words per row). */
  edges: Uint32Array
  /** Weak-edge map dilated by 1 px, for tolerant matching. */
  edgesDil: Uint32Array
  edgeCount: number
  /** Mean / std-dev of luma (0..255). */
  mean: number
  std: number
  /** Variance of the Laplacian on the working-resolution luma. */
  sharp: number
  /**
   * Where the slide/photo sits in the frame (see engine/content.ts): null when
   * it fills the frame, undefined when not measured for this sample (it is
   * measured once per stable stretch, not on every sample).
   */
  box?: Box | null
  /** CONTENT_W×CONTENT_H luma of the content box, for matching across framings. */
  cgray?: Uint8Array
  /** Pixel aspect ratio (w/h) of the content box. */
  caspect?: number
}

/** Size of the content thumbnail used to match one slide shown in different framings. */
export const CONTENT_W = 48
export const CONTENT_H = 36

export function workSize(w: number, h: number): { w: number; h: number } {
  const ww = WORK_W
  const hh = Math.max(16, Math.min(WORK_W, Math.round((WORK_W * h) / Math.max(1, w))))
  return { w: ww, h: hh }
}

export function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

/** Area-average an RGBA buffer down to a W×H luma image. */
export function downsampleLuma(rgba: ArrayLike<number>, w: number, h: number, W: number, H: number): Uint8Array {
  const out = new Uint8Array(W * H)
  for (let oy = 0; oy < H; oy++) {
    const y0 = Math.floor((oy * h) / H)
    const y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / H))
    for (let ox = 0; ox < W; ox++) {
      const x0 = Math.floor((ox * w) / W)
      const x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / W))
      let sum = 0
      let n = 0
      for (let y = y0; y < y1 && y < h; y++) {
        let p = (y * w + x0) * 4
        for (let x = x0; x < x1 && x < w; x++, p += 4) {
          sum += luma(rgba[p], rgba[p + 1], rgba[p + 2])
          n++
        }
      }
      out[oy * W + ox] = n ? Math.round(sum / n) : 0
    }
  }
  return out
}

/** Resample a luma image (area average) to another size. */
export function resampleGray(src: ArrayLike<number>, w: number, h: number, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H)
  for (let oy = 0; oy < H; oy++) {
    const y0 = Math.floor((oy * h) / H)
    const y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / H))
    for (let ox = 0; ox < W; ox++) {
      const x0 = Math.floor((ox * w) / W)
      const x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / W))
      let sum = 0
      let n = 0
      for (let y = y0; y < y1 && y < h; y++)
        for (let x = x0; x < x1 && x < w; x++) {
          sum += src[y * w + x]
          n++
        }
      out[oy * W + ox] = n ? sum / n : 0
    }
  }
  return out
}

export function colorHistogram(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const hist = new Float32Array(HIST_BINS)
  const total = w * h
  const step = total > 20000 ? 2 : 1
  let n = 0
  for (let i = 0; i < total; i += step) {
    const p = i * 4
    const bin = ((rgba[p] >> 6) << 4) | ((rgba[p + 1] >> 6) << 2) | (rgba[p + 2] >> 6)
    hist[bin]++
    n++
  }
  for (let i = 0; i < HIST_BINS; i++) hist[i] /= n || 1
  return hist
}

/** Sobel gradient magnitude (|gx| + |gy|), zero on the 1-px border. */
export function sobel(gray: ArrayLike<number>, W: number, H: number): Float32Array {
  const mag = new Float32Array(W * H)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      const tl = gray[i - W - 1], t = gray[i - W], tr = gray[i - W + 1]
      const l = gray[i - 1], r = gray[i + 1]
      const bl = gray[i + W - 1], b = gray[i + W], br = gray[i + W + 1]
      mag[i] = Math.abs(tr + 2 * r + br - tl - 2 * l - bl) + Math.abs(bl + 2 * b + br - tl - 2 * t - tr)
    }
  }
  return mag
}

/** Strong / weak edge thresholds (hysteresis), on 0..255 luma. */
export const EDGE_STRONG = 80
export const EDGE_WEAK = 32

/** Binary edge map: Sobel magnitude above an absolute threshold (noise-immune on flat frames). */
export function edgeMap(gray: ArrayLike<number>, W: number, H: number, threshold = 60): { edges: Uint8Array; count: number } {
  const edges = new Uint8Array(W * H)
  let count = 0
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      const tl = gray[i - W - 1], t = gray[i - W], tr = gray[i - W + 1]
      const l = gray[i - 1], r = gray[i + 1]
      const bl = gray[i + W - 1], b = gray[i + W], br = gray[i + W + 1]
      const gx = tr + 2 * r + br - tl - 2 * l - bl
      const gy = bl + 2 * b + br - tl - 2 * t - tr
      if (Math.abs(gx) + Math.abs(gy) > threshold) {
        edges[i] = 1
        count++
      }
    }
  }
  return { edges, count }
}

/** Variance of the 4-neighbour Laplacian: a standard focus/sharpness measure. */
export function laplacianVariance(gray: ArrayLike<number>, W: number, H: number): number {
  let sum = 0
  let sum2 = 0
  let n = 0
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      const v = gray[i - W] + gray[i + W] + gray[i - 1] + gray[i + 1] - 4 * gray[i]
      sum += v
      sum2 += v * v
      n++
    }
  }
  if (!n) return 0
  const m = sum / n
  return sum2 / n - m * m
}

/** Luma of an RGBA buffer at full size (used for sharpness). */
export function rgbaToLuma(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = luma(rgba[p], rgba[p + 1], rgba[p + 2])
  return out
}

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export function popcount(bits: Uint32Array): number {
  let n = 0
  for (let i = 0; i < bits.length; i++) n += popcount32(bits[i])
  return n
}

export function packBits(map: Uint8Array, W: number, H: number): Uint32Array {
  const wpr = W >> 5
  const out = new Uint32Array(wpr * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (map[y * W + x]) out[y * wpr + (x >> 5)] |= 1 << (x & 31)
  return out
}

/** Dilate a bit-packed map by `r` pixels (square neighbourhood). */
export function dilateBits(bits: Uint32Array, W: number, H: number, r: number): Uint32Array {
  const wpr = W >> 5
  const horiz = new Uint32Array(bits.length)
  for (let y = 0; y < H; y++) {
    const o = y * wpr
    for (let i = 0; i < wpr; i++) {
      let v = bits[o + i]
      for (let k = 1; k <= r; k++) {
        const lo = i > 0 ? bits[o + i - 1] >>> (32 - k) : 0
        const hi = i < wpr - 1 ? bits[o + i + 1] << (32 - k) : 0
        v |= (bits[o + i] << k) | lo | (bits[o + i] >>> k) | hi
      }
      horiz[o + i] = v >>> 0
    }
  }
  const out = new Uint32Array(bits.length)
  for (let y = 0; y < H; y++)
    for (let i = 0; i < wpr; i++) {
      let v = 0
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy
        if (yy >= 0 && yy < H) v |= horiz[yy * wpr + i]
      }
      out[y * wpr + i] = v >>> 0
    }
  return out
}

export function computeSignature(rgba: ArrayLike<number>, w: number, h: number, t: number): Signature {
  const gray = downsampleLuma(rgba, w, h, SIG_W, SIG_H)
  let sum = 0
  for (let i = 0; i < SIG_N; i++) sum += gray[i]
  const mean = sum / SIG_N
  let v = 0
  for (let i = 0; i < SIG_N; i++) v += (gray[i] - mean) ** 2
  const std = Math.sqrt(v / SIG_N)
  // Hysteresis: "edges" are strong gradients; matching tolerates any weak
  // gradient nearby, so re-encoding blur doesn't look like content change.
  const fine = downsampleLuma(rgba, w, h, FINE_W, FINE_H)
  const mag = sobel(fine, FINE_W, FINE_H)
  const strong = new Uint8Array(FINE_N)
  const weak = new Uint8Array(FINE_N)
  let count = 0
  for (let i = 0; i < FINE_N; i++) {
    if (mag[i] > EDGE_STRONG) {
      strong[i] = 1
      count++
    }
    if (mag[i] > EDGE_WEAK) weak[i] = 1
  }
  const edges = packBits(strong, FINE_W, FINE_H)
  const edgesDil = dilateBits(packBits(weak, FINE_W, FINE_H), FINE_W, FINE_H, 1)
  const sharp = laplacianVariance(rgbaToLuma(rgba, w, h), w, h)
  return { t, gray, hist: colorHistogram(rgba, w, h), edges, edgesDil, edgeCount: count, mean, std, sharp }
}

/** Near-uniform frame: black/white holds, fade troughs, empty slides. */
export function isBlank(s: Signature): boolean {
  return s.std < 6 || (s.std < 12 && s.edgeCount < 16)
}

/** Measure the content box of a frame and attach it (with a content thumbnail) to its signature. */
export function attachContent(sig: Signature, rgba: ArrayLike<number>, w: number, h: number): void {
  const r = detectContent(rgba, w, h)
  sig.box = r ? toBox(r, w, h) : null
  const x0 = r?.x ?? 0
  const y0 = r?.y ?? 0
  const cw = r?.w ?? w
  const ch = r?.h ?? h
  const out = new Uint8Array(CONTENT_W * CONTENT_H)
  for (let oy = 0; oy < CONTENT_H; oy++) {
    const ya = y0 + Math.floor((oy * ch) / CONTENT_H)
    const yb = Math.max(ya + 1, y0 + Math.floor(((oy + 1) * ch) / CONTENT_H))
    for (let ox = 0; ox < CONTENT_W; ox++) {
      const xa = x0 + Math.floor((ox * cw) / CONTENT_W)
      const xb = Math.max(xa + 1, x0 + Math.floor(((ox + 1) * cw) / CONTENT_W))
      let sum = 0
      let n = 0
      for (let y = ya; y < yb; y++)
        for (let x = xa; x < xb; x++) {
          const p = (y * w + x) * 4
          sum += luma(rgba[p], rgba[p + 1], rgba[p + 2])
          n++
        }
      out[oy * CONTENT_W + ox] = n ? Math.round(sum / n) : 0
    }
  }
  sig.cgray = out
  sig.caspect = cw / ch
}

/**
 * Builds the signature series frame by frame, measuring the content box once
 * a picture holds still (and every ~5 s of a long hold). Shared by the worker
 * and the offline verifier so both behave the same.
 */
export class SignatureStream {
  readonly sigs: Signature[] = []
  private stable = 0

  push(rgba: ArrayLike<number>, w: number, h: number, t: number, similar: (a: Signature, b: Signature) => boolean): Signature {
    const sig = computeSignature(rgba, w, h, t)
    const prev = this.sigs[this.sigs.length - 1]
    this.stable = prev && similar(prev, sig) ? this.stable + 1 : 0
    if (this.stable === 1 || (this.stable > 0 && this.stable % 25 === 0)) attachContent(sig, rgba, w, h)
    this.sigs.push(sig)
    return sig
  }

  /** Consecutive similar samples so far. */
  get stableCount(): number {
    return this.stable
  }
}
