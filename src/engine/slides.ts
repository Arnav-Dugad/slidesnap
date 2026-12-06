/**
 * From runs to slides: pick candidate frames, score confidence, hash, and flag duplicates.
 */
import { diffParts, frameDiff } from './diff'
import { dHash, hamming, pHash, type Hash64 } from './hash'
import { isBlank, type Signature } from './signature'
import { segment, type Run, type SegmentParams, type Segmentation } from './segment'

export interface RunInfo {
  /** Stable id for caching grabbed images: depends only on the run's extent. */
  key: string
  startIdx: number
  endIdx: number
  /** Time range on screen (s). */
  start: number
  end: number
  duration: number
  /** Representative sample (sharpest near the middle). */
  repIdx: number
  repT: number
  /** Candidate times for the full-resolution sharpest-frame pick. */
  candidates: number[]
  dhash: Hash64
  phash: Hash64
  confidence: number
  /** Steady non-zero motion within the run (e.g. Ken Burns). */
  motion: boolean
  /** Index (into the runs array) of the earlier slide this repeats. */
  duplicateOf: number | null
}

export interface Analysis {
  threshold: number
  noise: number
  fps: number
  d1: Float32Array
  times: Float32Array
  runs: RunInfo[]
}

export const DUP_DHASH = 8
export const DUP_PHASH = 10
/**
 * Duplicates must be near-identical frames, not merely "similar": a slide with
 * the same layout but a different word or accent colour is a different slide.
 */
export const DUP_LIMITS = { pixel: 0.015, hist: 0.06, local: 0.1 }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function pickCandidates(sigs: Signature[], r: Run, motion: boolean, max = 3): number[] {
  const len = r.endIdx - r.startIdx + 1
  const mid = (r.startIdx + r.endIdx) >> 1
  if (motion || len <= 2) {
    // A moving slide: the middle frame is the most representative.
    return [mid, mid - 1, mid + 1].filter((i) => i >= r.startIdx && i <= r.endIdx).slice(0, max)
  }
  const trim = Math.floor(len * 0.2)
  const idx: number[] = []
  for (let i = r.startIdx + trim; i <= r.endIdx - trim; i++) if (!isBlank(sigs[i])) idx.push(i)
  if (!idx.length) idx.push(mid)
  // Sharpest first; ties go to the sample closest to the middle.
  idx.sort((a, b) => sigs[b].sharp - sigs[a].sharp || Math.abs(a - mid) - Math.abs(b - mid))
  return idx.slice(0, max)
}

export function deriveRuns(sigs: Signature[], runs: Run[], seg: Pick<Segmentation, 'threshold' | 'noise' | 'fps' | 'd1'>, duration?: number): RunInfo[] {
  const n = sigs.length
  const { d1, threshold: T, noise, fps } = seg
  const half = 0.5 / (fps || 5)
  const total = duration ?? (n ? sigs[n - 1].t + half : 0)

  const infos: RunInfo[] = runs.map((r, ri) => {
    let sum = 0
    const ds: number[] = []
    for (let i = r.startIdx + 1; i <= r.endIdx; i++) {
      sum += d1[i]
      ds.push(d1[i])
    }
    const meanD = ds.length ? sum / ds.length : 0
    ds.sort((a, b) => a - b)
    const medD = ds.length ? ds[ds.length >> 1] : 0
    // Motion: the picture keeps drifting across the run (not just noise).
    const motion = ds.length >= 3 && medD > noise * 0.25 && frameDiff(sigs[r.startIdx + 1], sigs[r.endIdx - 1]) > Math.max(0.06, T * 0.6)
    const cands = pickCandidates(sigs, r, motion)
    const repIdx = cands[0]

    // Boundary strength: the biggest change just before / after this run.
    const prevEnd = ri > 0 ? runs[ri - 1].endIdx : -1
    const nextStart = ri < runs.length - 1 ? runs[ri + 1].startIdx : n
    let inMax = 0
    for (let i = Math.max(1, prevEnd + 1); i <= r.startIdx; i++) inMax = Math.max(inMax, d1[i])
    let outMax = 0
    for (let i = r.endIdx + 1; i <= Math.min(n - 1, nextStart); i++) outMax = Math.max(outMax, d1[i])
    const strength = (d: number, edge: boolean) => (edge ? 1 : clamp01(0.45 + 0.35 * Math.log2(Math.max(1e-6, d) / (T || 1))))
    const boundary = (strength(inMax, ri === 0) + strength(outMax, ri === runs.length - 1)) / 2
    const stability = motion ? 0.75 : clamp01(1 - meanD / (T || 1))
    const start = r.startIdx === 0 ? 0 : Math.max(0, sigs[r.startIdx].t - half)
    const end = r.endIdx === n - 1 ? Math.max(total, sigs[r.endIdx].t) : sigs[r.endIdx].t + half
    const durationS = Math.max(0, end - start)
    const durScore = clamp01(durationS / 1.5)
    const confidence = clamp01(0.45 * boundary + 0.35 * stability + 0.2 * durScore)

    const rep = sigs[repIdx]
    return {
      key: `${r.startIdx}-${r.endIdx}`,
      startIdx: r.startIdx,
      endIdx: r.endIdx,
      start,
      end,
      duration: durationS,
      repIdx,
      repT: rep.t,
      candidates: cands.map((i) => sigs[i].t),
      dhash: dHash(rep.gray),
      phash: pHash(rep.gray),
      confidence,
      motion,
      duplicateOf: null,
    }
  })
  markDuplicates(sigs, infos, T)
  return infos
}

export function isDuplicatePair(a: Signature, ah: [Hash64, Hash64], b: Signature, bh: [Hash64, Hash64], threshold: number): boolean {
  if (hamming(ah[0], bh[0]) > DUP_DHASH || hamming(ah[1], bh[1]) > DUP_PHASH) return false
  const p = diffParts(a, b)
  return p.score < threshold && p.pixel < DUP_LIMITS.pixel && p.hist < DUP_LIMITS.hist && p.local < DUP_LIMITS.local
}

/** Flag runs that repeat an earlier, non-adjacent slide. */
export function markDuplicates(sigs: Signature[], infos: RunInfo[], threshold: number): void {
  for (let i = 0; i < infos.length; i++) {
    infos[i].duplicateOf = null
    for (let j = 0; j < i; j++) {
      if (infos[j].duplicateOf !== null) continue
      if (isDuplicatePair(sigs[infos[i].repIdx], [infos[i].dhash, infos[i].phash], sigs[infos[j].repIdx], [infos[j].dhash, infos[j].phash], threshold)) {
        infos[i].duplicateOf = j
        break
      }
    }
  }
}

export function analyze(sigs: Signature[], params: SegmentParams, duration?: number): Analysis {
  const seg = segment(sigs, params)
  return {
    threshold: seg.threshold,
    noise: seg.noise,
    fps: seg.fps,
    d1: seg.d1,
    times: Float32Array.from(sigs, (s) => s.t),
    runs: deriveRuns(sigs, seg.runs, seg, duration),
  }
}

/** Re-derive after manual timeline edits (keeps the threshold of the last analysis). */
export function analyzeRuns(sigs: Signature[], runs: Run[], params: SegmentParams, duration?: number): Analysis {
  const seg = segment(sigs, params)
  const clean = runs
    .map((r) => ({ startIdx: Math.max(0, r.startIdx), endIdx: Math.min(sigs.length - 1, r.endIdx) }))
    .filter((r) => r.endIdx >= r.startIdx)
    .sort((a, b) => a.startIdx - b.startIdx)
  return {
    threshold: seg.threshold,
    noise: seg.noise,
    fps: seg.fps,
    d1: seg.d1,
    times: Float32Array.from(sigs, (s) => s.t),
    runs: deriveRuns(sigs, clean, seg, duration),
  }
}
