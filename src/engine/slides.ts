/**
 * From runs to slides: pick candidate frames, score confidence, hash, and flag duplicates.
 */
import { boxIoU, type Box } from './content'
import { diffParts, frameDiff } from './diff'
import { dHash, hamming, pHash, type Hash64 } from './hash'
import { CONTENT_H, CONTENT_W, isBlank, type Signature } from './signature'
import { segment, tagClips, type Run, type SegmentParams, type Segmentation } from './segment'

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
  /** Steady non-zero motion within the run (e.g. Ken Burns, or a video clip). */
  motion: boolean
  /** A video clip playing in the slideshow, not a still picture. */
  video: boolean
  /**
   * Index (into the runs array) of the slide this repeats. Usually an earlier
   * one; when the same content appears in several framings (e.g. in a window,
   * then fullscreen) the largest framing is kept as the original.
   */
  duplicateOf: number | null
  /** Where the content sits in the frame (null = fills it, undefined = not measured). */
  box?: Box | null
  /** Content thumbnail (CONTENT_W×CONTENT_H luma) and its pixel aspect ratio. */
  cgray?: Uint8Array
  caspect?: number
}

export interface Analysis {
  threshold: number
  noise: number
  fps: number
  d1: Float32Array
  times: Float32Array
  runs: RunInfo[]
  /**
   * The video shows its slides inside something (bars, a viewer, an app
   * window) consistently enough to crop to the content.
   */
  contentMode: boolean
  /** The most common content box (the main layout), when contentMode. */
  layout: Box | null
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
    const video = !!r.clip
    const motion = video || (ds.length >= 3 && medD > noise * 0.25 && frameDiff(sigs[r.startIdx + 1], sigs[r.endIdx - 1]) > Math.max(0.06, T * 0.6))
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
    // Content measurement: the measured sample nearest the representative.
    let cs: Signature | null = null
    for (let d = 0; d <= r.endIdx - r.startIdx && !cs; d++)
      for (const i of [repIdx - d, repIdx + d])
        if (i >= r.startIdx && i <= r.endIdx && sigs[i].box !== undefined) {
          cs = sigs[i]
          break
        }
    return {
      box: cs ? cs.box : undefined,
      cgray: cs?.cgray,
      caspect: cs?.caspect,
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
      video,
      duplicateOf: null,
    }
  })
  markDuplicates(sigs, infos, T, contentLayout(infos).contentMode)
  return infos
}

/**
 * Does the video show its slides inside something (bars, a viewer, a window)?
 * Only when the same content box recurs across many slides: in an ordinary
 * slide deck, the odd picture slide may look boxed, but never consistently.
 */
export function contentLayout(infos: RunInfo[]): { contentMode: boolean; layout: Box | null } {
  const measured = infos.filter((r) => r.box !== undefined)
  let layout: Box | null = null
  let best = 0
  for (const r of measured) {
    const rb = r.box
    if (!rb) continue
    const n = measured.reduce((c, o) => c + (o.box && boxIoU(o.box, rb) >= 0.9 ? 1 : 0), 0)
    if (n > best) {
      best = n
      layout = rb
    }
  }
  const contentMode = best >= 2 && best >= measured.length * 0.4
  return { contentMode, layout: contentMode ? layout : null }
}

export function isDuplicatePair(a: Signature, ah: [Hash64, Hash64], b: Signature, bh: [Hash64, Hash64], threshold: number): boolean {
  if (hamming(ah[0], bh[0]) > DUP_DHASH || hamming(ah[1], bh[1]) > DUP_PHASH) return false
  const p = diffParts(a, b)
  return p.score < threshold && p.pixel < DUP_LIMITS.pixel && p.hist < DUP_LIMITS.hist && p.local < DUP_LIMITS.local
}

/**
 * Resample a sub-window of a content thumbnail back to full thumbnail size
 * (bilinear). `fx/fy` are the window's size as a fraction, `ox/oy` its offset.
 */
function window(g: Uint8Array, fx: number, fy: number, ox: number, oy: number): Float32Array {
  const W = CONTENT_W
  const H = CONTENT_H
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const sy = Math.min(H - 1, (oy + ((y + 0.5) / H) * fy) * H - 0.5)
    const y0 = Math.max(0, Math.floor(sy))
    const y1 = Math.min(H - 1, y0 + 1)
    const wy = Math.max(0, sy - y0)
    for (let x = 0; x < W; x++) {
      const sx = Math.min(W - 1, (ox + ((x + 0.5) / W) * fx) * W - 0.5)
      const x0 = Math.max(0, Math.floor(sx))
      const x1 = Math.min(W - 1, x0 + 1)
      const wx = Math.max(0, sx - x0)
      const a = g[y0 * W + x0] * (1 - wx) + g[y0 * W + x1] * wx
      const b = g[y1 * W + x0] * (1 - wx) + g[y1 * W + x1] * wx
      out[y * W + x] = a * (1 - wy) + b * wy
    }
  }
  return out
}

/** Normalised cross-correlation and mean absolute difference (0..1) of two images. */
function similarity(a: ArrayLike<number>, b: ArrayLike<number>): { ncc: number; mad: number } {
  const n = a.length
  let ma = 0
  let mb = 0
  for (let i = 0; i < n; i++) {
    ma += a[i]
    mb += b[i]
  }
  ma /= n
  mb /= n
  let sab = 0
  let saa = 0
  let sbb = 0
  let mad = 0
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma
    const db = b[i] - mb
    sab += da * db
    saa += da * da
    sbb += db * db
    mad += Math.abs(a[i] - b[i])
  }
  const ncc = saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0
  return { ncc, mad: mad / n / 255 }
}

/**
 * Same content shown in a different framing (window vs fullscreen, a viewer
 * that crops the picture a little)? One framing may show only part of the
 * other, so the larger view is cropped to the other's aspect ratio at a few
 * alignments before comparing.
 */
export function isSameContent(a: RunInfo, b: RunInfo): boolean {
  if (boxIoU(a.box ?? null, b.box ?? null) >= 0.97) return false // same framing: the full-frame test decides
  const s = contentSimilarity(a, b)
  return !!s && s.ncc > SAME_CONTENT.ncc && s.mad < SAME_CONTENT.mad
}

export const SAME_CONTENT = { ncc: 0.85, mad: 0.08 }

/** Best alignment of two runs' content thumbnails (null when not comparable). */
export function contentSimilarity(a: RunInfo, b: RunInfo): { ncc: number; mad: number } | null {
  if (!a.cgray || !b.cgray || !a.caspect || !b.caspect) return null
  const ratio = a.caspect / b.caspect
  if (ratio > 1.35 || ratio < 1 / 1.35) return null
  const trials: Array<[Float32Array | Uint8Array, Float32Array | Uint8Array]> = []
  if (Math.abs(ratio - 1) < 0.02) trials.push([a.cgray, b.cgray])
  else {
    // The narrower (taller) one may show more height, or the wider one more width.
    const [tall, wide] = ratio < 1 ? [a, b] : [b, a]
    const f = Math.min(tall.caspect!, wide.caspect!) / Math.max(tall.caspect!, wide.caspect!)
    for (const o of [0, 0.5, 1]) {
      trials.push([window(tall.cgray!, 1, f, 0, (1 - f) * o), wide.cgray!])
      trials.push([tall.cgray!, window(wide.cgray!, f, 1, (1 - f) * o, 0)])
    }
  }
  let best: { ncc: number; mad: number } | null = null
  for (const [p, q] of trials) {
    const s = similarity(p, q)
    if (!best || s.ncc - s.mad > best.ncc - best.mad) best = s
  }
  return best
}

const area = (r: RunInfo) => (r.box ? r.box.w * r.box.h : 1)

/**
 * Flag runs that repeat another slide. Matching runs are grouped; in each
 * group the largest framing is the original (the earliest when framings are
 * equal), the rest point to it.
 */
export function markDuplicates(sigs: Signature[], infos: RunInfo[], threshold: number, contentMode = false): void {
  const parent = infos.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < infos.length; i++)
    for (let j = 0; j < i; j++) {
      if (find(i) === find(j) || infos[i].video || infos[j].video) continue
      const same = isDuplicatePair(sigs[infos[i].repIdx], [infos[i].dhash, infos[i].phash], sigs[infos[j].repIdx], [infos[j].dhash, infos[j].phash], threshold)
      if (same || (contentMode && isSameContent(infos[i], infos[j]))) parent[find(i)] = find(j)
    }
  const groups = new Map<number, number[]>()
  infos.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]))
  for (const r of infos) r.duplicateOf = null
  for (const members of groups.values()) {
    if (members.length < 2) continue
    // Largest framing wins; a framing must be clearly larger to beat an earlier one.
    let orig = members[0]
    for (const m of members) if (area(infos[m]) > area(infos[orig]) * 1.15) orig = m
    for (const m of members) if (m !== orig) infos[m].duplicateOf = orig
  }
}

export function analyze(sigs: Signature[], params: SegmentParams, duration?: number): Analysis {
  const seg = segment(sigs, params)
  const runs = deriveRuns(sigs, seg.runs, seg, duration)
  return {
    threshold: seg.threshold,
    noise: seg.noise,
    fps: seg.fps,
    d1: seg.d1,
    times: Float32Array.from(sigs, (s) => s.t),
    runs,
    ...contentLayout(runs),
  }
}

/** Re-derive after manual timeline edits (keeps the threshold of the last analysis). */
export function analyzeRuns(sigs: Signature[], runs: Run[], params: SegmentParams, duration?: number): Analysis {
  const seg = segment(sigs, params)
  const clean = runs
    .map((r) => ({ startIdx: Math.max(0, r.startIdx), endIdx: Math.min(sigs.length - 1, r.endIdx) }))
    .filter((r) => r.endIdx >= r.startIdx)
    .sort((a, b) => a.startIdx - b.startIdx)
  const derived = deriveRuns(sigs, tagClips(clean, seg.clips), seg, duration)
  return {
    threshold: seg.threshold,
    noise: seg.noise,
    fps: seg.fps,
    d1: seg.d1,
    times: Float32Array.from(sigs, (s) => s.t),
    runs: derived,
    ...contentLayout(derived),
  }
}
