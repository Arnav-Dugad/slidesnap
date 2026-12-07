/**
 * Video clips inside a slideshow (a photo viewer playing a home video between
 * photos, a slideshow app mixing clips with stills).
 *
 * A clip is a stretch of sustained change. Two other things change for a
 * while and must stay photos:
 *  - transitions (crossfades, fades): short, and every frame is a blend of
 *    the pictures on either side;
 *  - Ken Burns pans: a still picture moving along a smooth path, so each
 *    frame is the previous one shifted and zoomed. Footage is not: people
 *    move, the camera shakes, sensor noise and lighting change.
 * The Ken Burns test aligns consecutive 64×36 thumbnails (shift + zoom) and
 * looks at what alignment cannot explain, block by block.
 */
import { SIG_N, type Signature } from './signature'
import { median } from './stats'

const GW = 64
const GH = 36

/** Sample of `g` at fractional (x, y), clamped to the image. */
function bilinear(g: Uint8Array, x: number, y: number): number {
  const xc = Math.max(0, Math.min(GW - 1.001, x))
  const yc = Math.max(0, Math.min(GH - 1.001, y))
  const x0 = Math.floor(xc)
  const y0 = Math.floor(yc)
  const fx = xc - x0
  const fy = yc - y0
  const i = y0 * GW + x0
  const top = g[i] + (g[i + 1] - g[i]) * fx
  const bot = g[i + GW] + (g[i + GW + 1] - g[i + GW]) * fx
  return top + (bot - top) * fy
}

const M = 4 // margin left out of the comparison (content moving in/out of frame)
const BX = 7 // blocks across the inner region
const BY = 4

/** Per-block mean |a(warped) - b| for one shift/zoom, and their 90th percentile. */
function residual(a: Uint8Array, b: Uint8Array, s: number, dx: number, dy: number, step = 1): { mean: number; p90: number } {
  const cx = (GW - 1) / 2
  const cy = (GH - 1) / 2
  const bw = (GW - 2 * M) / BX
  const bh = (GH - 2 * M) / BY
  const sum = new Float64Array(BX * BY)
  const cnt = new Uint32Array(BX * BY)
  let tot = 0
  let n = 0
  for (let y = M; y < GH - M; y += step)
    for (let x = M; x < GW - M; x += step) {
      const v = Math.abs(bilinear(a, cx + (x - cx) * s + dx, cy + (y - cy) * s + dy) - b[y * GW + x])
      const k = Math.min(BY - 1, Math.floor((y - M) / bh)) * BX + Math.min(BX - 1, Math.floor((x - M) / bw))
      sum[k] += v
      cnt[k]++
      tot += v
      n++
    }
  const blocks = Array.from(sum, (v, k) => (cnt[k] ? v / cnt[k] : 0)).sort((p, q) => p - q)
  return { mean: tot / n, p90: blocks[Math.floor(0.9 * (blocks.length - 1))] }
}

export interface Alignment {
  s: number
  dx: number
  dy: number
  /** 90th-percentile block residual after alignment / before (gray levels). */
  p90: number
  raw90: number
}

/** Best shift + zoom taking `a` to `b` (coarse grid, then refined). */
export function align(a: Uint8Array, b: Uint8Array): Alignment {
  let best = { s: 1, dx: 0, dy: 0, e: Infinity }
  for (const s of [0.95, 0.97, 0.985, 1, 1.015, 1.03, 1.05])
    for (let dx = -3; dx <= 3; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const e = residual(a, b, s, dx, dy, 2).mean
        if (e < best.e) best = { s, dx, dy, e }
      }
  const c = best
  for (const ds of [-0.0075, 0, 0.0075])
    for (const ddx of [-0.5, -0.25, 0, 0.25, 0.5])
      for (const ddy of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const e = residual(a, b, c.s + ds, c.dx + ddx, c.dy + ddy, 2).mean
        if (e < best.e) best = { s: c.s + ds, dx: c.dx + ddx, dy: c.dy + ddy, e }
      }
  return { s: best.s, dx: best.dx, dy: best.dy, p90: residual(a, b, best.s, best.dx, best.dy).p90, raw90: residual(a, b, 1, 0, 0).p90 }
}

/** A step is explained (by a moving still picture) when aligning removes most of the change. */
const isExplained = (a: Alignment) => a.raw90 >= 2 && a.p90 <= 0.6 * a.raw90

/** Is the change from thumbnail `a` to `b` a shift + zoom of the same picture? */
export const explainedStep = (a: Uint8Array, b: Uint8Array) => isExplained(align(a, b))

export interface MotionModel {
  /** Share of sampled steps that a shift + zoom explains. */
  explained: number
  /** Median change of the per-step shift/zoom between sampled steps (smooth path → small). */
  wobble: number
  zoomWobble: number
  steps: Alignment[]
}

/**
 * A Ken Burns pan: alignment explains most steps *and* the path is smooth.
 * Handheld footage of a mostly static scene can be aligned too, but the camera
 * wobbles: the per-step shift jumps around (≥ 0.56 px measured; pans ≤ 0.5).
 */
export const isPan = (m: MotionModel) => m.explained >= 0.5 && m.wobble <= 0.5

/** How well a still picture moving along a smooth path explains samples from..to. */
export function motionModel(sigs: Signature[], from: number, to: number, maxSteps = 12): MotionModel {
  const steps: Alignment[] = []
  const count = Math.min(maxSteps, to - from)
  for (let k = 0; k < count; k++) {
    const i = from + 1 + Math.round((k * (to - from - 1)) / Math.max(1, count - 1))
    steps.push(align(sigs[i - 1].gray, sigs[i].gray))
  }
  const ok = steps.filter(isExplained).length
  const dv: number[] = []
  const ds: number[] = []
  for (let k = 1; k < steps.length; k++) {
    dv.push(Math.hypot(steps[k].dx - steps[k - 1].dx, steps[k].dy - steps[k - 1].dy))
    ds.push(Math.abs(steps[k].s - steps[k - 1].s))
  }
  const med = (v: number[]) => (v.length ? [...v].sort((p, q) => p - q)[v.length >> 1] : 0)
  return { explained: steps.length ? ok / steps.length : 0, wobble: med(dv), zoomWobble: med(ds), steps }
}

/**
 * Are frames from..to a transition between the pictures just outside them?
 * Each frame is fitted as a·before + b·after + c (covers crossfades, fades to
 * and from black, and a dip through black); most frames must fit closely.
 */
export function transitionLike(sigs: Signature[], from: number, to: number): boolean {
  if (from < 1 || to > sigs.length - 2) return false
  const A = sigs[from - 1].gray
  const B = sigs[to + 1].gray
  let fit = 0
  let total = 0
  const step = Math.max(1, Math.floor((to - from + 1) / 10))
  for (let k = from; k <= to; k += step) {
    const g = sigs[k].gray
    // Normal equations for [a, b, c].
    let aa = 0, ab = 0, a1 = 0, bb = 0, b1 = 0, ag = 0, bg = 0, g1 = 0
    for (let i = 0; i < SIG_N; i++) {
      aa += A[i] * A[i]; ab += A[i] * B[i]; a1 += A[i]; bb += B[i] * B[i]; b1 += B[i]; ag += A[i] * g[i]; bg += B[i] * g[i]; g1 += g[i]
    }
    const m = [[aa, ab, a1], [ab, bb, b1], [a1, b1, SIG_N]]
    const v = [ag, bg, g1]
    const x = solve3(m, v)
    let res = 0
    for (let i = 0; i < SIG_N; i++) res += Math.abs(g[i] - (x[0] * A[i] + x[1] * B[i] + x[2]))
    if (res / (SIG_N * 255) < 0.03) fit++
    total++
  }
  return total > 0 && fit / total >= 0.7
}

function solve3(m: number[][], v: number[]): number[] {
  const det = (q: number[][]) => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0])
  const d = det(m)
  if (Math.abs(d) < 1e-9) return [0, 0, v[2] / m[2][2]]
  return [0, 1, 2].map((c) => det(m.map((row, r) => row.map((val, k) => (k === c ? v[r] : val)))) / d)
}

/** Frames whose change from the previous sample counts as activity. */
export const CLIP_ACTIVE = 0.05
/**
 * Footage is never dead still: even a calm moment changes a little from
 * sample to sample (noise, small movements), while a photo held on screen
 * repeats exactly (change ≈ 0). Calm moments above this level don't break a clip.
 */
const CLIP_ALIVE = 0.025
/** A clip lasts at least this long, keeps changing (median step) and is mostly active. */
export const CLIP_MIN_SEC = 1.5
export const CLIP_MIN_MEDIAN = 0.08
const CLIP_ACTIVE_SHARE = 0.6
/** Transitions are shorter than this (s); a longer stretch can't be one. */
const MAX_TRANSITION_SEC = 2.5

export interface ClipSpan {
  /** First and last sample of the clip (inclusive). */
  start: number
  end: number
}

/**
 * Find video clips in a series of signatures (d1: change score per sample,
 * d1[i] = change from sample i-1 to i). Active stretches are split at spikes
 * (a cut between two moving things), and each piece is kept as a clip unless
 * it is too short or calm, a transition, or a Ken Burns pan.
 */
export function findClips(sigs: Signature[], d1: Float32Array, fps: number): ClipSpan[] {
  const n = sigs.length
  const out: ClipSpan[] = []
  const bridge = Math.max(1, Math.round(0.3 * fps))
  const minLen = Math.max(4, Math.round(CLIP_MIN_SEC * fps))
  const maxTransition = Math.round(MAX_TRANSITION_SEC * fps)
  const consider = (s: number, e: number) => {
    if (e - s + 1 < minLen) return
    const steps = Array.from(d1.subarray(s + 1, e + 1))
    if (median(steps) < CLIP_MIN_MEDIAN) return
    if (steps.filter((v) => v > CLIP_ACTIVE).length < CLIP_ACTIVE_SHARE * steps.length) return
    if (e - s + 1 <= maxTransition && transitionLike(sigs, s, e)) return
    if (isPan(motionModel(sigs, s, e))) return
    // A clip at the very start also owns sample 0 (which has no change score).
    out.push({ start: s === 1 ? 0 : s, end: e })
  }
  for (let i = 1; i < n; ) {
    if (d1[i] <= CLIP_ACTIVE) {
      i++
      continue
    }
    // Extend through live samples; bridge short dead-still dips.
    let j = i
    for (;;) {
      if (j + 1 < n && d1[j + 1] > CLIP_ALIVE) {
        j++
        continue
      }
      let k = j + 1
      while (k < n && k - j <= bridge && d1[k] <= CLIP_ALIVE) k++
      if (k < n && k - j <= bridge && d1[k] > CLIP_ALIVE) {
        j = k
        continue
      }
      break
    }
    // Spikes well above this stretch's own level are cuts between pieces.
    const spike = Math.max(0.3, 3 * median(d1.subarray(i, j + 1)))
    let s = i
    for (let k = i + 1; k <= j + 1; k++) {
      // A spike at k is a cut: sample k already shows the next picture.
      if (k === j + 1 || d1[k] > spike) {
        consider(s, k - 1)
        s = k
      }
    }
    i = j + 1
  }
  return out
}
