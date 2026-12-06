import { FINE_N, HIST_BINS, SIG_N, type Signature } from './signature'

/** Mean absolute luma difference, 0..1. */
export function pixelDiff(a: Signature, b: Signature): number {
  let s = 0
  const ga = a.gray
  const gb = b.gray
  for (let i = 0; i < SIG_N; i++) s += Math.abs(ga[i] - gb[i])
  return s / SIG_N / 255
}

/** Bhattacharyya distance between colour histograms, 0..1. */
export function histDistance(a: Signature, b: Signature): number {
  let bc = 0
  for (let i = 0; i < HIST_BINS; i++) bc += Math.sqrt(a.hist[i] * b.hist[i])
  return Math.sqrt(Math.max(0, 1 - Math.min(1, bc)))
}

function unmatched(a: Signature, b: Signature): number {
  // Strong edges of each frame with no weak edge within 1 px in the other.
  let n = 0
  for (let i = 0; i < a.edges.length; i++) {
    n += popcount32((a.edges[i] & ~b.edgesDil[i]) >>> 0)
    n += popcount32((b.edges[i] & ~a.edgesDil[i]) >>> 0)
  }
  return n
}

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

/**
 * Edge-map distance with a 1-pixel tolerance (on the 128×72 map): the share of
 * edge pixels in either frame with no counterpart near the same place in the
 * other. Robust to compression noise and slow drift, sensitive to new text.
 */
export function edgeDiff(a: Signature, b: Signature): number {
  const total = a.edgeCount + b.edgeCount
  if (total === 0) return 0
  if (a.edgeCount === 0 || b.edgeCount === 0) return 1
  return unmatched(a, b) / total
}

/**
 * Local change: unmatched edge pixels relative to a fixed area (1.5% of the
 * frame) rather than to all edges, so one changed line of text on a busy
 * slide still registers strongly.
 */
export function localChange(a: Signature, b: Signature): number {
  if (a.edgeCount === 0 && b.edgeCount === 0) return 0
  return Math.min(1, unmatched(a, b) / (FINE_N * 0.015))
}

export interface DiffParts {
  pixel: number
  hist: number
  edge: number
  local: number
  score: number
}

export function diffParts(a: Signature, b: Signature): DiffParts {
  const pixel = pixelDiff(a, b)
  const hist = histDistance(a, b)
  const edge = edgeDiff(a, b)
  const local = localChange(a, b)
  // Global evidence: weighted blend (pixel diff ×3 since typical cuts are 0.1–0.3).
  const global = 0.5 * Math.min(1, pixel * 3) + 0.25 * hist + 0.25 * edge
  // Local evidence: a concentrated change such as a new line of text.
  const score = Math.max(global, 0.5 * local)
  return { pixel, hist, edge, local, score }
}

/** Global-only difference (no local edge evidence): robust to slow drift. */
export function globalDiff(a: Signature, b: Signature): number {
  return 0.5 * Math.min(1, pixelDiff(a, b) * 3) + 0.25 * histDistance(a, b) + 0.25 * edgeDiff(a, b)
}

/** Combined difference score between two frames, 0..1. */
export function frameDiff(a: Signature, b: Signature): number {
  return diffParts(a, b).score
}

/**
 * Consecutive difference series with context-aware local evidence.
 * Fine-edge flicker (keyframe re-quantisation, edges drifting with Ken Burns)
 * looks like "local change" only when the picture is already moving, so inside
 * moving stretches local evidence counts half. On still slides it counts fully,
 * which is what makes a single changed line of text detectable.
 */
export function scoreSeries(sigs: Signature[]): Float32Array {
  const n = sigs.length
  const g = new Float32Array(n)
  const l = new Float32Array(n)
  for (let i = 1; i < n; i++) {
    const p = diffParts(sigs[i - 1], sigs[i])
    g[i] = 0.5 * Math.min(1, p.pixel * 3) + 0.25 * p.hist + 0.25 * p.edge
    l[i] = 0.5 * p.local
  }
  const out = new Float32Array(n)
  const R = 5
  const win: number[] = []
  for (let i = 1; i < n; i++) {
    win.length = 0
    for (let k = Math.max(1, i - R); k <= Math.min(n - 1, i + R); k++) if (k !== i) win.push(g[k])
    win.sort((a, b) => a - b)
    const ctx = win.length ? win[win.length >> 1] : 0
    out[i] = Math.max(g[i], ctx > MOVING_CONTEXT ? l[i] * 0.5 : l[i])
  }
  return out
}

/** Median global difference above which the surroundings count as "moving". */
export const MOVING_CONTEXT = 0.012

/** d[i] = diff(sig[i-lag], sig[i]); d[i<lag] = 0. */
export function diffSeries(sigs: Signature[], lag = 1): Float32Array {
  const out = new Float32Array(sigs.length)
  for (let i = lag; i < sigs.length; i++) out[i] = frameDiff(sigs[i - lag], sigs[i])
  return out
}

/**
 * Is `mid` a crossfade blend of `prev` and `next`? Solves for the best α in
 * mid ≈ α·prev + (1-α)·next and checks the residual is small relative to
 * how different prev and next are.
 */
export function isBlend(prev: Signature, next: Signature, mid: Signature): boolean {
  let num = 0
  let den = 0
  for (let i = 0; i < SIG_N; i++) {
    const d = prev.gray[i] - next.gray[i]
    num += (mid.gray[i] - next.gray[i]) * d
    den += d * d
  }
  if (den < 1e-6) return false
  const alpha = Math.max(0, Math.min(1, num / den))
  if (alpha < 0.04 || alpha > 0.96) return false // it is basically one of the two
  let res = 0
  for (let i = 0; i < SIG_N; i++) res += Math.abs(mid.gray[i] - (alpha * prev.gray[i] + (1 - alpha) * next.gray[i]))
  res /= SIG_N * 255
  const span = pixelDiff(prev, next)
  return res < 0.035 && res < 0.35 * span
}
