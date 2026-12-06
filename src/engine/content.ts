/**
 * Content-box detection: find the slide / photo rectangle inside whatever
 * surrounds it on screen: letterbox bars, a fullscreen viewer's margins, or an
 * application window with toolbars and a taskbar (screen recordings).
 *
 * The content's border is found as long straight *step* edges (the colour on
 * one side differs from the other along most of its length). Candidate
 * rectangles built from those lines are accepted when
 *   - all four sides are backed by such an edge (or the frame edge),
 *   - what surrounds the rectangle is flat (UI chrome, bars), not detail,
 *   - the inside has real detail, and
 *   - its aspect ratio is a standard picture/screen ratio.
 * Nested chrome (a window inside a window) is peeled level by level.
 *
 * Conservative by design: when in doubt it returns null (use the full frame).
 */
import type { Rect } from './crop'

/** Normalised rectangle (fractions of the frame). */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const STEP = 26 // colour step (0..255, max channel) that counts as an edge
const BUSY = 36 // local gradient above which a pixel is "detail"
const SIDE_COVER = 0.72 // share of a side that must lie on a step edge
const INNER_BUSY_MIN = 0.03 // the content must have some detail
const MIN_SIDE = 0.28 // content spans at least this share of each dimension
const MAX_LINES = 16

/** Width/height ratios of photos, slides and screens (landscape and portrait). */
const ASPECTS = [1, 5 / 4, 4 / 3, 3 / 2, 16 / 10, 16 / 9, 2, 21 / 9, 19.5 / 9]
const ASPECT_TOL = 0.045

export function isStandardAspect(w: number, h: number): boolean {
  const a = w / h
  for (const s of ASPECTS) {
    if (Math.abs(a / s - 1) <= ASPECT_TOL) return true
    if (Math.abs(a * s - 1) <= ASPECT_TOL) return true
  }
  return false
}

interface Planes {
  w: number
  h: number
  r: Uint8Array
  g: Uint8Array
  b: Uint8Array
}

function planes(rgba: ArrayLike<number>, w: number, h: number): Planes {
  const n = w * h
  const r = new Uint8Array(n)
  const g = new Uint8Array(n)
  const b = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    r[i] = rgba[p]
    g[i] = rgba[p + 1]
    b[i] = rgba[p + 2]
  }
  return { w, h, r, g, b }
}

/** Step strength across the boundary between a and b (2-px means on each side). */
function step(P: Planes, a0: number, a1: number, b0: number, b1: number): number {
  const d = (c: Uint8Array) => Math.abs(c[a0] + c[a1] - c[b0] - c[b1]) / 2
  return Math.max(d(P.r), d(P.g), d(P.b))
}

/** Integral image of a 0/1 map, (w+1)×(h+1). */
function integral(map: Uint8Array, w: number, h: number): Int32Array {
  const I = new Int32Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += map[y * w + x]
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row
    }
  }
  return I
}

function sumRect(I: Int32Array, w: number, x0: number, y0: number, x1: number, y1: number): number {
  if (x1 <= x0 || y1 <= y0) return 0
  const W = w + 1
  return I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]
}

/** Longest run of set entries allowing short gaps. */
function longestRun(get: (i: number) => number, n: number, gap: number): number {
  let best = 0
  let cur = 0
  let miss = 0
  for (let i = 0; i < n; i++) {
    if (get(i)) {
      cur += 1 + miss
      miss = 0
    } else if (cur > 0 && miss < gap) miss++
    else {
      cur = 0
      miss = 0
    }
    if (cur > best) best = cur
  }
  return best
}

/** Pick the strongest line positions with non-maximum suppression. */
function topLines(score: Float32Array, minScore: number): number[] {
  const order = Array.from(score.keys())
    .filter((i) => score[i] >= minScore)
    .sort((a, b) => score[b] - score[a])
  const out: number[] = []
  for (const i of order) {
    if (out.every((j) => Math.abs(j - i) > 2)) out.push(i)
    if (out.length >= MAX_LINES) break
  }
  return out
}


function buildMaps(P: Planes): { colPre: Int32Array[]; rowPre: Int32Array[]; busyI: Int32Array; colScore: Float32Array; rowScore: Float32Array } {
  const { w, h } = P
  const col = new Uint8Array((w + 1) * h) // boundary x (1..w-1), row y
  const row = new Uint8Array((h + 1) * w) // boundary y (1..h-1), column x
  for (let y = 0; y < h; y++)
    for (let x = 2; x < w - 1; x++) {
      const i = y * w + x
      if (step(P, i, i + 1, i - 1, i - 2) >= STEP) col[x * h + y] = 1
    }
  for (let y = 2; y < h - 1; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (step(P, i, i + w, i - w, i - 2 * w) >= STEP) row[y * w + x] = 1
    }
  // ±1 px tolerance + prefix sums along each line.
  const colPre: Int32Array[] = []
  const colScore = new Float32Array(w + 1)
  for (let x = 0; x <= w; x++) {
    const pre = new Int32Array(h + 1)
    const at = (y: number) => (x > 0 && x < w ? col[x * h + y] | col[(x - 1) * h + y] | col[(x + 1) * h + y] : 0)
    for (let y = 0; y < h; y++) pre[y + 1] = pre[y] + at(y)
    colPre.push(pre)
    colScore[x] = x > 0 && x < w ? longestRun(at, h, 2) / h : 0
  }
  const rowPre: Int32Array[] = []
  const rowScore = new Float32Array(h + 1)
  for (let y = 0; y <= h; y++) {
    const pre = new Int32Array(w + 1)
    const at = (x: number) => (y > 0 && y < h ? row[y * w + x] | row[(y - 1) * w + x] | row[(y + 1) * w + x] : 0)
    for (let x = 0; x < w; x++) pre[x + 1] = pre[x] + at(x)
    rowPre.push(pre)
    rowScore[y] = y > 0 && y < h ? longestRun(at, w, 2) / w : 0
  }
  // Detail map: local gradient.
  const busy = new Uint8Array(w * h)
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      const gx = Math.max(Math.abs(P.r[i + 1] - P.r[i]), Math.abs(P.g[i + 1] - P.g[i]), Math.abs(P.b[i + 1] - P.b[i]))
      const gy = Math.max(Math.abs(P.r[i + w] - P.r[i]), Math.abs(P.g[i + w] - P.g[i]), Math.abs(P.b[i + w] - P.b[i]))
      if (gx + gy > BUSY) busy[i] = 1
    }
  return { colPre, rowPre, busyI: integral(busy, w, h), colScore, rowScore }
}

type Built = ReturnType<typeof buildMaps>

interface Tone {
  r: number
  g: number
  b: number
}

const near = (a: Tone, b: Tone, tol: number) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol
const lumaOf = (t: Tone) => 0.299 * t.r + 0.587 * t.g + 0.114 * t.b
const DARK = 42 // dark chrome (window frames, dark-mode UI)
const BLACK = 20 // letterbox / viewer bars are essentially pure black

/** Up to two dominant colours of a region and the share of pixels close to either. */
function tones(P: Planes, x0: number, y0: number, x1: number, y1: number): { top: Tone[]; share: number; share1: number } {
  const { w } = P
  const count = new Uint32Array(512)
  const sr = new Float64Array(512)
  const sg = new Float64Array(512)
  const sb = new Float64Array(512)
  let n = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = y * w + x
      const bin = ((P.r[i] >> 5) << 6) | ((P.g[i] >> 5) << 3) | (P.b[i] >> 5)
      count[bin]++
      sr[bin] += P.r[i]
      sg[bin] += P.g[i]
      sb[bin] += P.b[i]
      n++
    }
  if (!n) return { top: [], share: 1, share1: 1 }
  let b1 = -1
  let b2 = -1
  for (let k = 0; k < 512; k++) {
    if (!count[k]) continue
    if (b1 < 0 || count[k] > count[b1]) {
      b2 = b1
      b1 = k
    } else if (b2 < 0 || count[k] > count[b2]) b2 = k
  }
  const mk = (k: number): Tone => ({ r: sr[k] / count[k], g: sg[k] / count[k], b: sb[k] / count[k] })
  const top = [mk(b1)]
  if (b2 >= 0 && count[b2] > n * 0.08) top.push(mk(b2))
  let c1 = 0
  let c12 = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = y * w + x
      const px = { r: P.r[i], g: P.g[i], b: P.b[i] }
      const a = near(px, top[0], 20)
      if (a) c1++
      if (a || (top[1] && near(px, top[1], 20))) c12++
    }
  return { top, share: c12 / n, share1: c1 / n }
}

/**
 * Peel rows/columns off `r` while they look like bars: black, or one of the
 * surrounding chrome `colours`. A line counts as a bar when `need` of its
 * pixels match, so small on-screen controls on a bar don't stop the peel.
 */
function peel(P: Planes, r: Rect, colours: Tone[], need = 0.9, maxShare = 0.3): Rect {
  const { w } = P
  const isBar = (x0: number, y0: number, x1: number, y1: number) => {
    let ok = 0
    let n = 0
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * w + x
        const px = { r: P.r[i], g: P.g[i], b: P.b[i] }
        if (lumaOf(px) < BLACK || colours.some((c) => near(px, c, 14))) ok++
        n++
      }
    return n > 0 && ok / n >= need
  }
  let { x: x0, y: y0 } = r
  let x1 = r.x + r.w
  let y1 = r.y + r.h
  const maxX = Math.floor(r.w * maxShare)
  const maxY = Math.floor(r.h * maxShare)
  for (let k = 0; k < maxY && isBar(x0, y0, x1, y0 + 1); k++) y0++
  for (let k = 0; k < maxY && isBar(x0, y1 - 1, x1, y1); k++) y1--
  for (let k = 0; k < maxX && isBar(x0, y0, x0 + 1, y1); k++) x0++
  for (let k = 0; k < maxX && isBar(x1 - 1, y0, x1, y1); k++) x1--
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Trim strips of window chrome still on the edges of a refined box: a viewer's
 * toolbar right above the picture, the gap above a taskbar. At 256 px such a
 * strip is only 3-4 px tall, so whether detection includes it depends on how
 * the frame was scaled; at full resolution it is unambiguous.
 *
 * Chrome colours are taken from just outside the box (black excluded: dark
 * pictures are left to the black-bar peel and its stricter test). A side is
 * trimmed only when its chrome-coloured lines end in a clear picture line
 * within 8% of the box; otherwise it is left alone.
 */
function peelChrome(P: Planes, r: Rect): Rect {
  const { w, h } = P
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.01))
  const chrome: Tone[] = []
  const sample = (x0: number, y0: number, x1: number, y1: number) => {
    if (x1 - x0 < 1 || y1 - y0 < 1) return
    const t = tones(P, x0, y0, x1, y1)
    if (t.share < 0.6) return
    for (const c of t.top) if (lumaOf(c) >= BLACK && !chrome.some((k) => near(k, c, 10))) chrome.push(c)
  }
  sample(Math.max(0, r.x - band), r.y, r.x, r.y + r.h)
  sample(r.x + r.w, r.y, Math.min(w, r.x + r.w + band), r.y + r.h)
  sample(r.x, Math.max(0, r.y - band), r.x + r.w, r.y)
  sample(r.x, r.y + r.h, r.x + r.w, Math.min(h, r.y + r.h + band))
  if (!chrome.length) return r

  const share = (x0: number, y0: number, x1: number, y1: number) => {
    let ok = 0
    let n = 0
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++, n++) {
        const i = y * w + x
        const px = { r: P.r[i], g: P.g[i], b: P.b[i] }
        if (chrome.some((c) => near(px, c, 16))) ok++
      }
    return n ? ok / n : 0
  }
  /** Chrome lines from one side, ending in a clear picture line; 0 if none or unclear. */
  const depth = (max: number, line: (k: number) => number) => {
    let k = 0
    while (k < max && line(k) >= 0.6) k++
    if (k === 0 || k >= max) return 0
    if (line(k) < 0.35) return k
    return k + 1 < max && line(k + 1) < 0.35 ? k + 1 : 0 // one blended line at the boundary
  }
  let { x: x0, y: y0 } = r
  let x1 = r.x + r.w
  let y1 = r.y + r.h
  const maxY = Math.floor(r.h * 0.08)
  const maxX = Math.floor(r.w * 0.08)
  y0 += depth(maxY, (k) => share(x0, y0 + k, x1, y0 + k + 1))
  y1 -= depth(maxY, (k) => share(x0, y1 - k - 1, x1, y1 - k))
  x0 += depth(maxX, (k) => share(x0 + k, y0, x0 + k + 1, y1))
  x1 -= depth(maxX, (k) => share(x1 - k - 1, y0, x1 - k, y1))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Find the content rectangle strictly inside `outer` (pixel coords, end-exclusive). */
function innerContent(P: Planes, M: Built, outer: Rect, debug?: (msg: string) => void): { rect: Rect; ring: Tone[] } | null {
  const { w } = P
  const ox1 = outer.x + outer.w
  const oy1 = outer.y + outer.h
  const minW = Math.max(8, outer.w * MIN_SIDE)
  const minH = Math.max(8, outer.h * MIN_SIDE)
  const colScore = new Float32Array(M.colScore.length)
  for (let x = outer.x + 1; x < ox1; x++) colScore[x] = M.colScore[x]
  const rowScore = new Float32Array(M.rowScore.length)
  for (let y = outer.y + 1; y < oy1; y++) rowScore[y] = M.rowScore[y]
  const xs = [outer.x, ...topLines(colScore, (minH * 0.7) / P.h), ox1].sort((a, b) => a - b)
  const ys = [outer.y, ...topLines(rowScore, (minW * 0.7) / w), oy1].sort((a, b) => a - b)

  const colCover = (x: number, y0: number, y1: number) => {
    if (x === outer.x || x === ox1) return 1
    const a = y0 + 2
    const b = y1 - 2
    return b > a ? (M.colPre[x][b] - M.colPre[x][a]) / (b - a) : 0
  }
  const rowCover = (y: number, x0: number, x1: number) => {
    if (y === outer.y || y === oy1) return 1
    const a = x0 + 2
    const b = x1 - 2
    return b > a ? (M.rowPre[y][b] - M.rowPre[y][a]) / (b - a) : 0
  }

  // Cheap geometric filters first, then the colour checks largest-first.
  const cands: Rect[] = []
  for (let a = 0; a < xs.length; a++)
    for (let b = a + 1; b < xs.length; b++) {
      const x0 = xs[a]
      const x1 = xs[b]
      if (x1 - x0 < minW) continue
      for (let c = 0; c < ys.length; c++)
        for (let d = c + 1; d < ys.length; d++) {
          const y0 = ys[c]
          const y1 = ys[d]
          if (y1 - y0 < minH) continue
          if (x0 === outer.x && x1 === ox1 && y0 === outer.y && y1 === oy1) continue
          if (!isStandardAspect(x1 - x0, y1 - y0)) continue
          if (colCover(x0, y0, y1) < SIDE_COVER || colCover(x1, y0, y1) < SIDE_COVER) continue
          if (rowCover(y0, x0, x1) < SIDE_COVER || rowCover(y1, x0, x1) < SIDE_COVER) continue
          cands.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
        }
    }
  cands.sort((p, q) => q.w * q.h - p.w * p.h)
  debug?.(`outer ${JSON.stringify(outer)} lines x[${xs}] y[${ys}] candidates ${cands.length}`)

  for (const r of cands.slice(0, 150)) {
    const x0 = r.x
    const y0 = r.y
    const x1 = r.x + r.w
    const y1 = r.y + r.h
    // The surroundings, one strip per inset side (1 px gap to skip edge blur).
    const strips: Array<[number, number, number, number]> = []
    if (y0 > outer.y) strips.push([outer.x, outer.y, ox1, Math.max(outer.y, y0 - 1)])
    if (y1 < oy1) strips.push([outer.x, Math.min(oy1, y1 + 1), ox1, oy1])
    if (x0 > outer.x) strips.push([outer.x, y0, Math.max(outer.x, x0 - 1), y1])
    if (x1 < ox1) strips.push([Math.min(ox1, x1 + 1), y0, ox1, y1])
    const ringArea = strips.reduce((s, [a, b, c, d]) => s + Math.max(0, c - a) * Math.max(0, d - b), 0)
    if (ringArea < outer.w * outer.h * 0.03) {
      debug?.(`${JSON.stringify(r)} ring too small`)
      continue
    }
    // Each strip must be chrome: one or two flat colours...
    const live = strips.filter(([a, b, c, d]) => c - a >= 1 && d - b >= 1)
    const st = live.map(([a, b, c, d]) => tones(P, a, b, c, d))
    // Thin strips (toolbars, status bars) carry icons and text: be more lenient.
    const thin = live.map(([a, b, c, d]) => (c - a === outer.w ? (d - b) / outer.h : (c - a) / outer.w) <= 0.12)
    if (!st.length || st.some((t, i) => t.share < (thin[i] ? 0.6 : 0.78))) {
      debug?.(`${JSON.stringify(r)} surroundings not chrome ${st.map((t) => t.share.toFixed(2))}`)
      continue
    }
    // ...that recur around the content (window chrome) or are dark (bars).
    // A thin strip of its own colour (a taskbar, a toolbar) is fine as long
    // as the rest of the surroundings agree.
    const dims = live.map(([a, b, c, d]) => (c - a === outer.w ? (d - b) / outer.h : (c - a) / outer.w))
    const agrees = st.map((t, i) => lumaOf(t.top[0]) < DARK || st.some((u, j) => j !== i && u.top.some((c) => near(c, t.top[0], 40))))
    const consistent = agrees.some(Boolean) && st.every((_t, i) => agrees[i] || (dims[i] <= 0.15 && st.length > 1))
    if (!consistent) {
      debug?.(`${JSON.stringify(r)} chrome colours inconsistent`)
      continue
    }
    if (st.length === 1 && !(lumaOf(st[0].top[0]) < DARK && st[0].share1 >= 0.8)) continue
    // The content itself has detail.
    const ix0 = x0 + 2
    const iy0 = y0 + 2
    const ix1 = x1 - 2
    const iy1 = y1 - 2
    const innerBusy = sumRect(M.busyI, w, ix0, iy0, ix1, iy1) / Math.max(1, (ix1 - ix0) * (iy1 - iy0))
    if (innerBusy < INNER_BUSY_MIN) {
      debug?.(`${JSON.stringify(r)} no detail inside`)
      continue
    }
    // A side on the outer border must not have swallowed a strip of chrome
    // (a taskbar, a toolbar) cut off from the content by a straight line.
    const chromeStrip = (a: number, b: number, c: number, d: number) => c - a >= 1 && d - b >= 1 && tones(P, a, b, c, d).share >= 0.78
    const scanY = Math.max(2, Math.round(r.h * 0.15))
    const scanX = Math.max(2, Math.round(r.w * 0.15))
    let tucked = false
    if (y1 === oy1)
      for (let y = y1 - 2; y > y1 - scanY && !tucked; y--) if (rowCover(y, x0, x1) >= 0.8) tucked = chromeStrip(x0, y + 1, x1, y1)
    if (y0 === outer.y)
      for (let y = y0 + 2; y < y0 + scanY && !tucked; y++) if (rowCover(y, x0, x1) >= 0.8) tucked = chromeStrip(x0, y0, x1, y - 1)
    if (x1 === ox1)
      for (let x = x1 - 2; x > x1 - scanX && !tucked; x--) if (colCover(x, y0, y1) >= 0.8) tucked = chromeStrip(x + 1, y0, x1, y1)
    if (x0 === outer.x)
      for (let x = x0 + 2; x < x0 + scanX && !tucked; x++) if (colCover(x, y0, y1) >= 0.8) tucked = chromeStrip(x0, y0, x - 1, y1)
    if (tucked) {
      debug?.(`${JSON.stringify(r)} swallowed a chrome strip`)
      continue
    }
    // A side on the outer border must not have swallowed a bar of the same chrome.
    const ring = st.flatMap((t) => t.top)
    const bandX = Math.max(2, Math.round(r.w * 0.04))
    const bandY = Math.max(2, Math.round(r.h * 0.04))
    const bands: Array<[number, number, number, number]> = []
    if (y0 === outer.y) bands.push([x0, y0, x1, y0 + bandY])
    if (y1 === oy1) bands.push([x0, y1 - bandY, x1, y1])
    if (x0 === outer.x) bands.push([x0, y0, x0 + bandX, y1])
    if (x1 === ox1) bands.push([x1 - bandX, y0, x1, y1])
    const swallowed = bands.some(([a, b, c, d]) => {
      const t = tones(P, a, b, c, d)
      return t.share1 >= 0.9 && ring.some((c2) => near(c2, t.top[0], 30))
    })
    if (swallowed) {
      // Keep it, but trim those bars off (a dark photo edge hides the true border).
      const trimmed = peel(P, r, ring)
      if (trimmed.w < minW || trimmed.h < minH) continue
      return { rect: trimmed, ring }
    }
    return { rect: r, ring }
  }
  return null
}

/**
 * Content rectangle in pixel coordinates of the given (small, ~256 px wide)
 * RGBA image, or null when the content fills the frame.
 */
export function detectContent(rgba: ArrayLike<number>, w: number, h: number, debug?: (msg: string) => void): Rect | null {
  if (w < 32 || h < 32) return null
  const P = planes(rgba, w, h)
  const M = buildMaps(P)
  // Plain bars first (tolerant of small on-screen controls), then chrome.
  let box: Rect = peel(P, { x: 0, y: 0, w, h }, [], 0.85)
  let ring: Tone[] = []
  for (let level = 0; level < 3; level++) {
    const inner = innerContent(P, M, box, debug)
    if (!inner) break
    box = inner.rect
    ring = inner.ring
  }
  // Trim leftovers of the surrounding chrome (strict: whole lines only).
  box = peel(P, box, ring, 0.96, 0.12)
  // Ignore slivers and implausibly small results.
  const minInsetX = w * 0.015
  const minInsetY = h * 0.015
  const inset = box.x > minInsetX || box.y > minInsetY || w - (box.x + box.w) > minInsetX || h - (box.y + box.h) > minInsetY
  if (!inset || box.w < w * MIN_SIDE || box.h < h * MIN_SIDE) return null
  return box
}

export function toBox(r: Rect, w: number, h: number): Box {
  return { x: r.x / w, y: r.y / h, w: r.w / w, h: r.h / h }
}

/** Intersection over union of two normalised boxes (null = full frame). */
export function boxIoU(a: Box | null, b: Box | null): number {
  const A = a ?? { x: 0, y: 0, w: 1, h: 1 }
  const B = b ?? { x: 0, y: 0, w: 1, h: 1 }
  const ix = Math.max(0, Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x))
  const iy = Math.max(0, Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y))
  const inter = ix * iy
  return inter / (A.w * A.h + B.w * B.h - inter)
}

/**
 * Refine a box found on a small image against the full-resolution frame:
 * each inset side snaps to the strongest step within ±`radius` px.
 */
function refineBox(P: Planes, box: Box, radius: number): Rect {
  const { w, h } = P
  let x0 = Math.round(box.x * w)
  let y0 = Math.round(box.y * h)
  let x1 = Math.round((box.x + box.w) * w)
  let y1 = Math.round((box.y + box.h) * h)
  const colStrength = (x: number) => {
    if (x < 2 || x > w - 2) return -1
    let s = 0
    let n = 0
    for (let y = y0 + 4; y < y1 - 4; y += 2, n++) {
      const i = y * w + x
      s += step(P, i, i + 1 < w * h ? i + 1 : i, i - 1, i - 2)
    }
    return n ? s / n : 0
  }
  const rowStrength = (y: number) => {
    if (y < 2 || y > h - 2) return -1
    let s = 0
    let n = 0
    for (let x = x0 + 4; x < x1 - 4; x += 2, n++) {
      const i = y * w + x
      s += step(P, i, i + w < w * h ? i + w : i, i - w, i - 2 * w)
    }
    return n ? s / n : 0
  }
  const snap = (v: number, inset: boolean, f: (v: number) => number) => {
    if (!inset) return v
    let best = v
    let bs = -1
    for (let d = -radius; d <= radius; d++) {
      const s = f(v + d)
      if (s > bs) {
        bs = s
        best = v + d
      }
    }
    return best
  }
  x0 = snap(x0, x0 > 0, colStrength)
  x1 = snap(x1, x1 < w, colStrength)
  y0 = snap(y0, y0 > 0, rowStrength)
  y1 = snap(y1, y1 < h, rowStrength)
  // Step boundaries sit between pixels; trim one more pixel on inset sides so
  // no anti-aliased sliver of the surroundings survives.
  if (x0 > 0) x0 += 1
  if (y0 > 0) y0 += 1
  if (x1 < w) x1 -= 1
  if (y1 < h) y1 -= 1
  x0 = Math.max(0, Math.min(w - 1, x0))
  y0 = Math.max(0, Math.min(h - 1, y0))
  x1 = Math.max(x0 + 1, Math.min(w, x1))
  y1 = Math.max(y0 + 1, Math.min(h, y1))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Area-average an RGBA image down to `W` px wide (aspect kept). */
function shrink(rgba: ArrayLike<number>, w: number, h: number, W: number): { data: Uint8ClampedArray; w: number; h: number } {
  const H = Math.max(16, Math.round((W * h) / w))
  const out = new Uint8ClampedArray(W * H * 4)
  for (let oy = 0; oy < H; oy++) {
    const y0 = Math.floor((oy * h) / H)
    const y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / H))
    for (let ox = 0; ox < W; ox++) {
      const x0 = Math.floor((ox * w) / W)
      const x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / W))
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let y = y0; y < y1; y += 2)
        for (let x = x0; x < x1; x += 2) {
          const p = (y * w + x) * 4
          r += rgba[p]
          g += rgba[p + 1]
          b += rgba[p + 2]
          n++
        }
      const q = (oy * W + ox) * 4
      out[q] = r / n
      out[q + 1] = g / n
      out[q + 2] = b / n
      out[q + 3] = 255
    }
  }
  return { data: out, w: W, h: H }
}

/** Is everything outside `box` black bars (e.g. a fullscreen viewer)? */
function surroundedByBlack(P: Planes, box: Box): boolean {
  const { w, h } = P
  const x0 = Math.round(box.x * w)
  const y0 = Math.round(box.y * h)
  const x1 = Math.round((box.x + box.w) * w)
  const y1 = Math.round((box.y + box.h) * h)
  const regions: Array<[number, number, number, number]> = []
  const m = 3
  if (y0 > m) regions.push([0, 0, w, y0 - m])
  if (y1 < h - m) regions.push([0, y1 + m, w, h])
  if (x0 > m) regions.push([0, y0, x0 - m, y1])
  if (x1 < w - m) regions.push([x1 + m, y0, w, y1])
  if (!regions.length) return false
  const step = Math.max(1, Math.round(w / 512))
  return regions.every(([a, b, c, d]) => {
    let dark = 0
    let n = 0
    for (let y = b; y < d; y += step)
      for (let x = a; x < c; x += step) {
        const i = y * w + x
        if (0.299 * P.r[i] + 0.587 * P.g[i] + 0.114 * P.b[i] < BLACK) dark++
        n++
      }
    return n === 0 || dark / n >= 0.85
  })
}

const inside = (a: Box, b: Box, tol = 0.01) =>
  a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.w <= b.x + b.w + tol && a.y + a.h <= b.y + b.h + tol

/**
 * Where to crop a full-resolution frame. `box` is what pass 1 measured for this
 * slide (undefined = not measured: detect now); `layout` the video's main
 * content box. A box found *inside* a black-barred layout is distrusted (it is
 * probably a picture inside the slide) and the layout is used instead; black
 * bars left inside it (a portrait photo) are trimmed afterwards.
 */
export function locateContent(rgba: ArrayLike<number>, w: number, h: number, opts: { box?: Box | null; layout: Box | null }): Rect | null {
  const P = planes(rgba, w, h)
  let box = opts.box
  if (box === undefined) {
    const small = shrink(rgba, w, h, 256)
    const r = detectContent(small.data, small.w, small.h)
    box = r ? toBox(r, small.w, small.h) : null
  }
  const D = opts.layout
  let pick: Box | null = box
  if (D && surroundedByBlack(P, D) && (!box || inside(box, D))) pick = D
  if (!pick) return null
  // The box was measured ~256 px wide: allow ~3 of those pixels of error.
  const radius = Math.ceil((3 * w) / 256) + 2
  let r = refineBox(P, pick, radius)
  r = peel(P, r, [], 0.85, 0.15)
  r = peelChrome(P, r)
  const full = r.x <= w * 0.01 && r.y <= h * 0.01 && r.x + r.w >= w * 0.99 && r.y + r.h >= h * 0.99
  return full || r.w < w * MIN_SIDE || r.h < h * MIN_SIDE ? null : r
}
