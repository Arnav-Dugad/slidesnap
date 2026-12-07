/**
 * Synthetic slideshow generator for tests: renders RGBA frames of procedurally
 * drawn "slides", with noise, crossfades, fades, pushes and Ken Burns motion.
 */
import { computeSignature, type Signature } from '../signature'

export const W = 256
export const H = 144

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

/** A slide is drawn at 2× size so Ken Burns can crop/zoom into it. */
export interface SlideArt {
  w: number
  h: number
  px: Uint8ClampedArray
}

export function makeSlide(seed: number, w = W * 2, h = H * 2): SlideArt {
  const r = rng(seed * 7919 + 13)
  const px = new Uint8ClampedArray(w * h * 4)
  const bg = [Math.floor(r() * 80) + (seed % 2 ? 170 : 20), Math.floor(r() * 200), Math.floor(r() * 200)]
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = bg[0]
    px[i * 4 + 1] = bg[1]
    px[i * 4 + 2] = bg[2]
    px[i * 4 + 3] = 255
  }
  const shapes = 5 + Math.floor(r() * 6)
  for (let s = 0; s < shapes; s++) {
    const x0 = Math.floor(r() * w * 0.8)
    const y0 = Math.floor(r() * h * 0.8)
    const sw = Math.floor(w * (0.08 + r() * 0.3))
    const sh = Math.floor(h * (0.04 + r() * 0.25))
    const c = [Math.floor(r() * 256), Math.floor(r() * 256), Math.floor(r() * 256)]
    for (let y = y0; y < Math.min(h, y0 + sh); y++)
      for (let x = x0; x < Math.min(w, x0 + sw); x++) {
        const p = (y * w + x) * 4
        px[p] = c[0]
        px[p + 1] = c[1]
        px[p + 2] = c[2]
      }
  }
  return { w, h, px }
}

/** Render the slide (optionally zoomed/panned) to a W×H frame. */
export function render(art: SlideArt, zoom = 1, panX = 0.5, panY = 0.5): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4)
  const vw = art.w / zoom
  const vh = art.h / zoom
  const ox = (art.w - vw) * panX
  const oy = (art.h - vh) * panY
  // Box-filtered bilinear resampling, like a real encoder's scaler.
  const fx = vw / W
  const fy = vh / H
  const px = art.px
  const sample = (sx: number, sy: number, c: number) => {
    const x0 = Math.max(0, Math.min(art.w - 2, Math.floor(sx)))
    const y0 = Math.max(0, Math.min(art.h - 2, Math.floor(sy)))
    const wx = Math.max(0, Math.min(1, sx - x0))
    const wy = Math.max(0, Math.min(1, sy - y0))
    const p = (y0 * art.w + x0) * 4 + c
    const top = px[p] + (px[p + 4] - px[p]) * wx
    const bot = px[p + art.w * 4] + (px[p + art.w * 4 + 4] - px[p + art.w * 4]) * wx
    return top + (bot - top) * wy
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = (y * W + x) * 4
      for (let c = 0; c < 3; c++) {
        // 2×2 supersampling to avoid aliasing when zoomed out.
        let v = 0
        for (const [ax, ay] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) v += sample(ox + (x + ax) * fx - 0.5, oy + (y + ay) * fy - 0.5, c)
        out[d + c] = v / 4
      }
      out[d + 3] = 255
    }
  return out
}

export function blend(a: Uint8ClampedArray, b: Uint8ClampedArray, alpha: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(a.length)
  for (let i = 0; i < a.length; i++) out[i] = a[i] * (1 - alpha) + b[i] * alpha
  return out
}

export function solid(v: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4).fill(v)
  for (let i = 3; i < out.length; i += 4) out[i] = 255
  return out
}

/** Horizontal push transition: b slides in from the right. */
export function push(a: Uint8ClampedArray, b: Uint8ClampedArray, p: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(a.length)
  const shift = Math.round(p * W)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const src = x + shift < W ? a : b
      const sx = x + shift < W ? x + shift : x + shift - W
      const s = (y * W + sx) * 4
      const d = (y * W + x) * 4
      out[d] = src[s]
      out[d + 1] = src[s + 1]
      out[d + 2] = src[s + 2]
      out[d + 3] = 255
    }
  return out
}

/** Compression-like noise. */
export function noisy(f: Uint8ClampedArray, amp: number, seed: number): Uint8ClampedArray {
  if (!amp) return f
  const r = rng(seed + 1)
  const out = new Uint8ClampedArray(f.length)
  for (let i = 0; i < f.length; i++) out[i] = (i & 3) === 3 ? 255 : f[i] + (r() - 0.5) * 2 * amp
  return out
}

export type Step =
  | { kind: 'hold'; slide: number; sec: number; kenBurns?: boolean; /** Ken Burns speed (1 = gentle). */ pan?: number }
  | { kind: 'clip'; scene: number; sec: number; tripod?: boolean }
  | { kind: 'cut' }
  | { kind: 'crossfade'; sec: number }
  | { kind: 'fadeBlack'; sec: number; holdSec?: number }
  | { kind: 'push'; sec: number }

/**
 * Build a sampled timeline. Transitions blend from the last frame of the previous
 * hold to the first frame of the next one.
 */
export function buildVideo(steps: Step[], fps = 5, noiseAmp = 4): Signature[] {
  const arts = new Map<number, SlideArt>()
  const art = (id: number) => {
    if (!arts.has(id)) arts.set(id, makeSlide(id))
    return arts.get(id)!
  }
  const still = new Map<number, Uint8ClampedArray>()
  // Ken Burns at a realistic pace: ~3% zoom and a slow pan per second.
  const holdFrame = (s: Extract<Step, { kind: 'hold' }>, u: number) => {
    if (s.kenBurns) {
      const sec = u * s.sec * (s.pan ?? 1)
      return render(art(s.slide), 1.05 + 0.03 * sec, Math.min(1, 0.3 + 0.04 * sec), 0.5)
    }
    if (!still.has(s.slide)) still.set(s.slide, render(art(s.slide), 1.0))
    return still.get(s.slide)!
  }

  // A home video: the camera pans with handheld jitter (or stays on a tripod),
  // a person walks through, and the sensor adds noise.
  const clipFrame = (s: Extract<Step, { kind: 'clip' }>, k: number, n: number) => {
    const u = n > 1 ? k / (n - 1) : 0
    const t = k / fps
    const jx = s.tripod ? 0 : 0.03 * Math.sin(t * 7.3)
    const jy = s.tripod ? 0 : 0.03 * Math.sin(t * 6.1 + 2)
    const f = render(art(s.scene), 1.6, s.tripod ? 0.4 : Math.min(1, Math.max(0, 0.2 + 0.6 * u + jx)), 0.5 + jy)
    const px = W * (0.15 + 0.7 * u)
    const py = H * 0.6 + 4 * Math.abs(Math.sin(t * 8))
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const dx = (x - px) / (W * 0.07)
        const dy = (y - py) / (H * 0.25)
        if (dx * dx + dy * dy < 1) f.set([215, 160, 120], (y * W + x) * 4)
      }
    return noisy(f, 10, 1000 + k * 31 + s.scene)
  }

  const frames: Uint8ClampedArray[] = []
  const dt = 1 / fps
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i]
    if (st.kind === 'hold') {
      const n = Math.max(1, Math.round(st.sec * fps))
      for (let k = 0; k < n; k++) frames.push(holdFrame(st, n > 1 ? k / (n - 1) : 0.5))
    } else if (st.kind === 'clip') {
      const n = Math.max(1, Math.round(st.sec * fps))
      for (let k = 0; k < n; k++) frames.push(clipFrame(st, k, n))
    } else if (st.kind !== 'cut') {
      const prev = steps[i - 1] as Extract<Step, { kind: 'hold' }>
      const next = steps[i + 1] as Extract<Step, { kind: 'hold' }>
      const a = holdFrame(prev, 1)
      const b = holdFrame(next, 0)
      if (st.kind === 'fadeBlack') {
        const n = Math.max(1, Math.round((st.sec / 2) * fps))
        const black = solid(0)
        for (let k = 1; k <= n; k++) frames.push(blend(a, black, k / (n + 1)))
        for (let k = 0; k < Math.round((st.holdSec ?? 0.4) * fps); k++) frames.push(black)
        for (let k = 1; k <= n; k++) frames.push(blend(black, b, k / (n + 1)))
      } else {
        const n = Math.max(1, Math.round(st.sec * fps))
        for (let k = 1; k <= n; k++) {
          const p = k / (n + 1)
          frames.push(st.kind === 'crossfade' ? blend(a, b, p) : push(a, b, p))
        }
      }
    }
  }
  return frames.map((f, i) => computeSignature(noisy(f, noiseAmp, i), W, H, i * dt))
}

export function slideCount(steps: Step[]): number {
  return steps.filter((s) => s.kind === 'hold' || s.kind === 'clip').length
}
