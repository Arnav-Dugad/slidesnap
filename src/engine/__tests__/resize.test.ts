import { describe, expect, it } from 'vitest'
import { areaDownscale } from '../resize'

function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y)
      px.set([r, g, b, 255], (y * w + x) * 4)
    }
  return px
}

describe('areaDownscale', () => {
  it('averages the covered pixels', () => {
    // 4×2 → 2×1: left half is (0,100,200) and (100,100,0); right half white.
    const src = image(4, 2, (x, y) => (x < 2 ? (y === 0 ? [0, 100, 200] : [100, 100, 0]) : [255, 255, 255]))
    const dst = new Uint8ClampedArray(2 * 1 * 4)
    areaDownscale(src, 4, 2, dst, 2, 1)
    expect([...dst]).toEqual([50, 100, 100, 255, 255, 255, 255, 255])
  })

  it('keeps flat colour flat and handles non-integer ratios', () => {
    const src = image(1280, 720, () => [12, 34, 56])
    const dst = new Uint8ClampedArray(256 * 144 * 4)
    areaDownscale(src, 1280, 720, dst, 256, 144)
    for (let i = 0; i < dst.length; i += 4) expect([dst[i], dst[i + 1], dst[i + 2], dst[i + 3]]).toEqual([12, 34, 56, 255])
    const odd = new Uint8ClampedArray(97 * 61 * 4)
    areaDownscale(image(333, 211, () => [200, 100, 50]), 333, 211, odd, 97, 61)
    expect(odd[odd.length - 4]).toBe(200)
  })

  it('preserves the position of an edge', () => {
    // Vertical edge at 3/4 of the width survives at 3/4 of the output.
    const src = image(400, 10, (x) => (x < 300 ? [0, 0, 0] : [255, 255, 255]))
    const dst = new Uint8ClampedArray(100 * 1 * 4)
    areaDownscale(src, 400, 10, dst, 100, 1)
    expect(dst[74 * 4]).toBe(0)
    expect(dst[75 * 4]).toBe(255)
  })
})
