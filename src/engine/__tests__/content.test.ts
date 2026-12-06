import { describe, expect, it } from 'vitest'
import { boxIoU, detectContent, isStandardAspect, locateContent, type Box } from '../content'
import { attachContent, computeSignature } from '../signature'
import { contentLayout, isSameContent, type RunInfo } from '../slides'
import { H, W } from './synthetic'

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

type RGB = [number, number, number]

/** A "photo" defined in normalised coordinates, so it can be drawn at any size. */
function photo(seed: number): (u: number, v: number) => RGB {
  const r = rng(seed * 104729 + 7)
  const base: RGB = [60 + r() * 140, 60 + r() * 140, 60 + r() * 140]
  const blobs = Array.from({ length: 14 }, () => ({ u: r(), v: r(), rad: 0.05 + r() * 0.18, c: [r() * 255, r() * 255, r() * 255] as RGB }))
  return (u, v) => {
    const c: RGB = [base[0] + 50 * Math.sin(u * 9 + seed), base[1] + 40 * Math.cos(v * 7), base[2] + 30 * Math.sin((u + v) * 5)]
    for (const b of blobs) {
      const d = Math.hypot(u - b.u, (v - b.v) * 0.75)
      if (d < b.rad) for (let k = 0; k < 3; k++) c[k] = b.c[k] * 0.8 + c[k] * 0.2
    }
    // Fine texture (stripes) so the content has real detail.
    const tex = 18 * Math.sin(u * 160) * Math.sin(v * 120)
    return [c[0] + tex, c[1] + tex, c[2] + tex]
  }
}

class Canvas {
  px: Uint8ClampedArray
  constructor(
    public w = W,
    public h = H,
    bg: RGB = [0, 0, 0],
  ) {
    this.px = new Uint8ClampedArray(w * h * 4)
    this.fill(0, 0, w, h, bg)
  }
  fill(x0: number, y0: number, w: number, h: number, c: RGB) {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const p = (y * this.w + x) * 4
        this.px[p] = c[0]
        this.px[p + 1] = c[1]
        this.px[p + 2] = c[2]
        this.px[p + 3] = 255
      }
  }
  draw(img: (u: number, v: number) => RGB, x0: number, y0: number, w: number, h: number) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = img((x + 0.5) / w, (y + 0.5) / h)
        const p = ((y0 + y) * this.w + x0 + x) * 4
        this.px[p] = c[0]
        this.px[p + 1] = c[1]
        this.px[p + 2] = c[2]
      }
  }
  /** A row of small "icons" (UI controls). */
  icons(x0: number, y: number, n: number, gap: number, c: RGB) {
    for (let i = 0; i < n; i++) this.fill(x0 + i * gap, y, 3, 3, c)
  }
}

const near = (r: { x: number; y: number; w: number; h: number } | null, e: { x: number; y: number; w: number; h: number }, tol = 2) =>
  !!r && Math.abs(r.x - e.x) <= tol && Math.abs(r.y - e.y) <= tol && Math.abs(r.x + r.w - (e.x + e.w)) <= tol && Math.abs(r.y + r.h - (e.y + e.h)) <= tol

/** Fullscreen photo viewer: 4:3 picture, black bars, a few controls on the right bar. */
function viewer(seed: number) {
  const c = new Canvas()
  c.draw(photo(seed), 32, 0, 192, 144)
  c.fill(245, 60, 4, 8, [200, 200, 200]) // "next" button
  c.fill(246, 100, 2, 2, [230, 40, 40]) // cursor
  return c
}

/** Photo inside an application window (dark chrome, toolbar with icons, taskbar). */
function windowed(seed: number) {
  const c = new Canvas(W, H, [32, 35, 50])
  c.fill(0, 0, W, 10, [40, 43, 58]) // title / toolbar strip
  c.icons(90, 4, 8, 9, [190, 190, 210])
  c.draw(photo(seed), 48, 14, 160, 120)
  c.fill(0, 136, W, 8, [200, 202, 216]) // taskbar
  c.icons(70, 138, 14, 9, [40, 90, 200])
  return c
}

describe('content box detection', () => {
  it('finds the picture between black bars, despite on-screen controls', () => {
    expect(near(detectContent(viewer(1).px, W, H), { x: 32, y: 0, w: 192, h: 144 })).toBe(true)
  })

  it('finds the picture inside application chrome (toolbar, taskbar)', () => {
    const r = detectContent(windowed(2).px, W, H)
    expect(near(r, { x: 48, y: 14, w: 160, h: 120 })).toBe(true)
  })

  it('leaves a full-frame picture alone', () => {
    const c = new Canvas()
    c.draw(photo(3), 0, 0, W, H)
    expect(detectContent(c.px, W, H)).toBeNull()
  })

  it('does not treat a dark slide background as black bars', () => {
    const c = new Canvas(W, H, [27, 27, 27])
    for (let y = 30; y < 110; y += 14) c.fill(40, y, 120 + ((y * 7) % 60), 6, [230, 230, 230]) // text lines
    expect(detectContent(c.px, W, H)).toBeNull()
  })

  it('knows standard picture aspect ratios', () => {
    expect(isStandardAspect(1920, 1080)).toBe(true)
    expect(isStandardAspect(1024, 768)).toBe(true)
    expect(isStandardAspect(1080, 1920)).toBe(true)
    expect(isStandardAspect(300, 100)).toBe(false)
  })

  it('trims a toolbar and a gap left on the box at full resolution', () => {
    // Photo viewer window: a toolbar with icons right above the photo and a
    // strip of window background below it, then the taskbar. The hint
    // (as measured at 256 px) wrongly includes both strips.
    const navy: RGB = [32, 35, 50]
    const c = new Canvas(W * 4, H * 4, navy)
    c.fill(0, 0, W * 4, 40, [0, 0, 0])
    c.icons(400, 58, 8, 40, [200, 200, 215]) // toolbar icons, 3×3 each
    c.fill(400, 56, 3, 9, [200, 200, 215])
    c.draw(photo(13), 180, 80, 640, 480)
    c.fill(0, 590, W * 4, 6, [205, 207, 220]) // taskbar
    const hint: Box = { x: 180 / 1024, y: 50 / 576, w: 640 / 1024, h: 540 / 576 }
    const r = locateContent(c.px, c.w, c.h, { box: hint, layout: null })
    expect(near(r, { x: 180, y: 80, w: 640, h: 480 }, 3)).toBe(true)
  })

  it('does not trim a dark picture edge as chrome', () => {
    // Viewer with black bars; the photo's top rows are dark (night sky).
    const c = new Canvas(W * 4, H * 4)
    const p = photo(14)
    c.draw((u, v) => (v < 0.06 ? [24, 26, 30] : p(u, v)), 128, 0, 768, 576)
    const box: Box = { x: 128 / 1024, y: 0, w: 768 / 1024, h: 1 }
    expect(near(locateContent(c.px, c.w, c.h, { box, layout: null }), { x: 128, y: 0, w: 768, h: 576 }, 3)).toBe(true)
  })

  it('refines the box at full resolution', () => {
    // Same viewer layout drawn at 4× size.
    const big = new Canvas(W * 4, H * 4)
    big.draw(photo(4), 128, 0, 768, 576)
    const box: Box = { x: 32 / 256, y: 0, w: 192 / 256, h: 1 }
    const r = locateContent(big.px, big.w, big.h, { box, layout: null })
    expect(near(r, { x: 128, y: 0, w: 768, h: 576 }, 3)).toBe(true)
  })
})

/** A run as analysis would describe it, measured on one frame. */
function runOf(frame: Canvas): RunInfo {
  const sig = computeSignature(frame.px, W, H, 0)
  attachContent(sig, frame.px, W, H)
  return { box: sig.box, cgray: sig.cgray, caspect: sig.caspect } as RunInfo
}

describe('same content in different framings', () => {
  it('matches a photo shown windowed and fullscreen', () => {
    expect(isSameContent(runOf(windowed(5)), runOf(viewer(5)))).toBe(true)
  })

  it('matches when the viewer crops part of the picture', () => {
    // Fullscreen view that cuts off the bottom 10% of the photo.
    const c = new Canvas()
    const p = photo(6)
    c.draw((u, v) => p(u, v * 0.9), 32, 8, 192, 136)
    expect(isSameContent(runOf(windowed(6)), runOf(c))).toBe(true)
  })

  it('does not match different photos', () => {
    for (const [a, b] of [
      [7, 8],
      [9, 10],
      [11, 12],
    ])
      expect(isSameContent(runOf(windowed(a)), runOf(viewer(b)))).toBe(false)
  })
})

describe('content mode (is this a screen recording?)', () => {
  const run = (box: Box | null) => ({ box }) as RunInfo

  it('is on when one content box recurs across the video', () => {
    const vb: Box = { x: 0.125, y: 0, w: 0.75, h: 1 }
    const runs = [run({ x: 0.13, y: 0.2, w: 0.5, h: 0.7 }), ...Array.from({ length: 8 }, () => run(vb)), run(null)]
    const { contentMode, layout } = contentLayout(runs)
    expect(contentMode).toBe(true)
    expect(boxIoU(layout, vb)).toBeGreaterThan(0.99)
  })

  it('is off for a slide deck where only a few slides look boxed', () => {
    const runs = [
      run(null),
      run({ x: 0.1, y: 0.2, w: 0.6, h: 0.6 }),
      run(null),
      run(null),
      run({ x: 0.3, y: 0.1, w: 0.5, h: 0.7 }),
      run(null),
      run(null),
      run({ x: 0.05, y: 0.4, w: 0.8, h: 0.45 }),
    ]
    expect(contentLayout(runs).contentMode).toBe(false)
  })
})
