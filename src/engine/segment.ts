/**
 * Segmentation: turn a series of frame signatures into stable runs (slides),
 * treating everything in between as transitions.
 *
 *  A. Hard events: samples whose consecutive difference d1 exceeds the adaptive
 *     threshold T. Hard cuts, fast crossfades, push/slide transitions.
 *  B. Gradual transitions: short bursts of "moving" samples (d1 above the noise
 *     level) with a real net content change across them. Slow crossfades/fades.
 *     Sustained motion is Ken Burns and stays inside one slide.
 *  C. Lagged difference peaks inside long pieces: a crossfade between two slides
 *     that are both in motion.
 *  D. Drop blank pieces (black/white holds) and crossfade blend frames.
 *  E. Merge neighbouring pieces that show the same content.
 *
 * Video clips (see clips.ts) are found first and kept whole as their own
 * pieces. Their samples are left out of the threshold statistics: a minute of
 * moving footage would otherwise raise the bar until real cuts between photos
 * no longer count.
 */
import { explainedStep, findClips, isPan, motionModel, type ClipSpan } from './clips'
import { frameDiff, globalDiff, isBlend, scoreSeries } from './diff'
import { isBlank, type Signature } from './signature'
import { MAD_SIGMA, mad, median, sensitivityParams } from './stats'

export interface SegmentParams {
  /** 0..1, see sensitivityParams. */
  sensitivity: number
  /** Longest change still treated as a transition (s). Longer = motion within a slide. */
  maxFadeSec?: number
  /** Diagnostic hook: receives the pieces after each step. */
  debug?: (step: string, runs: Run[]) => void
}

export interface Run {
  startIdx: number
  endIdx: number // inclusive
  /** A video clip, not a still picture. */
  clip?: boolean
}

export interface Segmentation {
  threshold: number
  noise: number
  fps: number
  d1: Float32Array
  runs: Run[]
  clips: ClipSpan[]
}

/** Flag runs that are (mostly) a video clip. */
export function tagClips(runs: Run[], clips: ClipSpan[]): Run[] {
  return runs.map((r) => {
    const len = r.endIdx - r.startIdx + 1
    const inside = clips.reduce((t, c) => t + Math.max(0, Math.min(r.endIdx, c.end) - Math.max(r.startIdx, c.start) + 1), 0)
    const { clip: _, ...plain } = r
    return inside * 2 >= len ? { ...plain, clip: true } : plain
  })
}

export function estimateFps(sigs: Signature[]): number {
  if (sigs.length < 2) return 5
  const span = sigs[sigs.length - 1].t - sigs[0].t
  return span > 0 ? (sigs.length - 1) / span : 5
}

interface Marks {
  /** Sample belongs to a transition. */
  inter: Uint8Array
  /** A new piece starts at this sample (a cut lies just before it). */
  cut: Uint8Array
}

function pieces(n: number, m: Marks): Run[] {
  const out: Run[] = []
  let start = -1
  for (let i = 0; i < n; i++) {
    if (m.inter[i]) {
      if (start >= 0) out.push({ startIdx: start, endIdx: i - 1 })
      start = -1
      continue
    }
    if (start >= 0 && m.cut[i]) {
      out.push({ startIdx: start, endIdx: i - 1 })
      start = i
    } else if (start < 0) start = i
  }
  if (start >= 0) out.push({ startIdx: start, endIdx: n - 1 })
  return out
}

export function segment(sigs: Signature[], params: SegmentParams): Segmentation {
  const n = sigs.length
  const fps = estimateFps(sigs)
  const d1 = scoreSeries(sigs)
  if (n === 0) return { threshold: 0, noise: 0, fps, d1, runs: [], clips: [] }
  if (n === 1) return { threshold: 0, noise: 0, fps, d1, runs: isBlank(sigs[0]) ? [] : [{ startIdx: 0, endIdx: 0 }], clips: [] }

  const clips = findClips(sigs, d1, fps)
  const inClip = new Uint8Array(n)
  for (const c of clips) inClip.fill(1, c.start, c.end + 1)
  // Statistics from the still parts: not inside a clip, not its cut out.
  const still: number[] = []
  for (let i = 1; i < n; i++) if (!inClip[i] && !inClip[i - 1]) still.push(d1[i])
  const vals = still.length >= 10 ? Float32Array.from(still) : d1.subarray(1)
  const med = median(vals)
  const sigma = MAD_SIGMA * mad(vals, med)
  const { k, floor } = sensitivityParams(params.sensitivity)
  const T = Math.max(floor, med + k * sigma)
  const noise = Math.min(T * 0.6, Math.max(0.02, med + 3 * sigma))
  const maxFade = Math.max(2, Math.round((params.maxFadeSec ?? 2.5) * fps))

  const m: Marks = { inter: new Uint8Array(n), cut: new Uint8Array(n) }
  for (const c of clips) {
    m.cut[c.start] = 1
    if (c.end + 1 < n) m.cut[c.end + 1] = 1
  }

  // Samples p..q-1 are transitional; a new piece starts at q.
  const markTransition = (p: number, q: number) => {
    for (let x = p; x < q; x++) m.inter[x] = 1
    m.cut[q] = 1
  }
  // A transition must actually change the content: a cursor passing over a
  // slide, or a one-frame flash, leaves the frames on either side alike.
  const netChange = (p: number, q: number, thr: number) => frameDiff(sigs[Math.max(0, p - 1)], sigs[q]) > thr
  const eventGroups = (from: number, to: number) => {
    const groups: Array<[number, number]> = []
    for (let x = from; x <= to; ) {
      if (d1[x] > T) {
        let j = x
        while (j + 1 <= to && d1[j + 1] > T) j++
        groups.push([x, j])
        x = j + 1
      } else x++
    }
    return groups
  }
  const gapMin = Math.max(4, Math.round(0.8 * fps))

  // ── A+B. active runs: stretches where d1 exceeds the noise level ──
  // Short dips that stay near the noise level (motion hovering around it)
  // are bridged; truly still samples (a short static slide) are not.
  const dipMax = Math.max(1, Math.round(0.4 * fps))
  for (let i = 1; i < n; ) {
    if (d1[i] <= noise || inClip[i]) {
      i++
      continue
    }
    let q = i
    for (;;) {
      if (q + 1 < n && d1[q + 1] > noise && !inClip[q + 1]) {
        q++
        continue
      }
      let k = 1
      while (k <= dipMax && q + k < n && d1[q + k] <= noise && d1[q + k] > noise * 0.5 && !inClip[q + k]) k++
      if (k > 1 && q + k < n && d1[q + k] > noise && !inClip[q + k]) {
        q += k
        continue
      }
      break
    }
    const groups = eventGroups(i, q)
    if (q - i + 1 <= maxFade) {
      if (!groups.length) {
        // Gradual change (slow crossfade / fade) with no single big step:
        // a transition only if the content really changed across it.
        if (globalDiff(sigs[i - 1], sigs[q]) > T) markTransition(i, q)
      } else {
        // One transition, unless long quiet-ish gaps separate the big steps
        // (then the gap is probably a short slide of its own).
        let spanStart = i
        for (let g = 0; g < groups.length; g++) {
          const last = g === groups.length - 1
          if (last || groups[g + 1][0] - groups[g][1] - 1 >= gapMin) {
            const end = last ? q : groups[g][1]
            if (netChange(spanStart, end, T)) markTransition(spanStart, end)
            if (!last) spanStart = groups[g + 1][0]
          }
        }
      }
    } else {
      // Sustained motion (Ken Burns etc.): only steps that stand well above
      // this stretch's own motion level are cuts.
      const evT = Math.max(T, 3 * median(d1.subarray(i, q + 1)))
      let from = i
      let to = q
      if (isPan(motionModel(sigs, i, q))) {
        // A pan: its steps are a shift + zoom. Steps at either end that are
        // not (a crossfade from or to a still picture) are a transition; a
        // fast pan's steps are as large as the fade's, so size alone misses it.
        const unexplained = (x: number) => d1[x] <= evT && !explainedStep(sigs[x - 1].gray, sigs[x].gray)
        while (from - i < maxFade && from < q && unexplained(from)) from++
        if (from > i && netChange(i, from, T)) markTransition(i, from)
        while (q - to < maxFade && to > from && q + 1 < n && unexplained(to)) to--
        if (to < q && netChange(to + 1, q + 1, T)) markTransition(to + 1, q + 1)
      }
      for (let x = from; x <= to; ) {
        if (d1[x] > evT) {
          let j = x
          while (j + 1 <= to && d1[j + 1] > evT) j++
          if (netChange(x, j, evT)) markTransition(x, j)
          x = j + 1
        } else x++
      }
    }
    i = q + 1
  }

  params.debug?.('AB', pieces(n, m))
  // ── C. lagged-difference peaks (crossfades between moving slides) ─
  const L = Math.max(2, Math.round(fps))
  for (const p of pieces(n, m)) {
    const len = p.endIdx - p.startIdx + 1
    if (len < 2 * L + 2 || inClip[p.startIdx]) continue
    const first = p.startIdx + L
    const dl = new Float32Array(p.endIdx - first + 1)
    // Global score only: edges drifting with camera motion must not register.
    for (let i = first; i <= p.endIdx; i++) dl[i - first] = globalDiff(sigs[i - L], sigs[i])
    const base = median(dl)
    const thr = Math.max(T, 2 * base, base + Math.max(0.5 * T, 5 * MAD_SIGMA * mad(dl, base)))
    for (let j = 0; j < dl.length; ) {
      if (dl[j] <= thr) {
        j++
        continue
      }
      let e = j
      while (e + 1 < dl.length && dl[e + 1] > thr) e++
      const r1 = j + first
      const r2 = e + first
      if (r2 - r1 + 1 <= L + maxFade) {
        const before = Math.max(p.startIdx, Math.min(r1 - 1, r2 - L))
        const after = Math.min(p.endIdx, Math.max(r1, r2 - L + 1))
        if (before - p.startIdx < L) {
          // The piece begins mid-transition (e.g. the tail of a fade): trim it.
          for (let x = p.startIdx; x < after; x++) m.inter[x] = 1
        } else if (p.endIdx - after < L) {
          for (let x = before + 1; x <= p.endIdx; x++) m.inter[x] = 1
        } else if (after > before && globalDiff(sigs[before], sigs[after]) > T) {
          // A real slide on both sides: split.
          for (let x = before + 1; x < after; x++) m.inter[x] = 1
          m.cut[after] = 1
        }
      }
      j = e + 1
    }
  }

  // ── D. blanks and blend frames ───────────────────────────────────
  let runs = pieces(n, m)
  params.debug?.('C', runs)
  const mid = (r: Run) => sigs[(r.startIdx + r.endIdx) >> 1]
  runs = runs.filter((r, idx) => {
    const len = r.endIdx - r.startIdx + 1
    if (len > maxFade || idx === 0 || idx === runs.length - 1 || inClip[r.startIdx]) return true
    return !isBlend(sigs[runs[idx - 1].endIdx], sigs[runs[idx + 1].startIdx], mid(r))
  })
  runs = runs
    .map((r) => {
      let blank = 0
      for (let i = r.startIdx; i <= r.endIdx; i++) if (isBlank(sigs[i])) blank++
      if (blank / (r.endIdx - r.startIdx + 1) >= 0.5) return null
      let { startIdx, endIdx } = r
      while (startIdx < endIdx && isBlank(sigs[startIdx])) startIdx++
      while (endIdx > startIdx && isBlank(sigs[endIdx])) endIdx--
      return { startIdx, endIdx }
    })
    .filter((r): r is Run => r !== null)

  params.debug?.('D', runs)
  // ── E. merge neighbours with the same content ───────────────────
  const merged: Run[] = []
  for (const r of runs) {
    const prev = merged[merged.length - 1]
    const clipEdge = prev && (inClip[prev.startIdx] || inClip[r.startIdx])
    if (prev && !clipEdge && frameDiff(sigs[prev.endIdx], sigs[r.startIdx]) < T * 0.5 && frameDiff(mid(prev), mid(r)) < T * 0.5) {
      prev.endIdx = r.endIdx
    } else merged.push({ ...r })
  }

  return { threshold: T, noise, fps, d1, runs: tagClips(merged, clips), clips }
}
