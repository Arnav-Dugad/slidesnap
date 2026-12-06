import { describe, expect, it } from 'vitest'
import { diffParts, edgeDiff, frameDiff, histDistance, isBlend, pixelDiff } from '../diff'
import { computeSignature, isBlank, laplacianVariance } from '../signature'
import { blend, H, makeSlide, noisy, render, solid, W } from './synthetic'

const sig = (f: Uint8ClampedArray, t = 0) => computeSignature(f, W, H, t)

describe('difference scoring', () => {
  const a = render(makeSlide(1))
  const b = render(makeSlide(2))

  it('is ~0 for identical frames', () => {
    expect(frameDiff(sig(a), sig(a))).toBeLessThan(1e-9)
  })

  it('stays low under compression-like noise', () => {
    const p = diffParts(sig(a), sig(noisy(a, 6, 3)))
    expect(p.score).toBeLessThan(0.05)
    expect(p.pixel).toBeLessThan(0.02)
  })

  it('is high for different slides', () => {
    const p = diffParts(sig(a), sig(b))
    expect(p.score).toBeGreaterThan(0.2)
    expect(pixelDiff(sig(a), sig(b))).toBeGreaterThan(0.05)
    expect(histDistance(sig(a), sig(b))).toBeGreaterThan(0.2)
    expect(edgeDiff(sig(a), sig(b))).toBeGreaterThan(0.3)
  })

  it('is symmetric and bounded', () => {
    const x = frameDiff(sig(a), sig(b))
    expect(frameDiff(sig(b), sig(a))).toBeCloseTo(x, 10)
    expect(x).toBeLessThanOrEqual(1)
  })

  it('ignores a one-pixel drift (edge tolerance)', () => {
    const art = makeSlide(5)
    const s1 = sig(render(art, 1.1, 0.5, 0.5))
    const s2 = sig(render(art, 1.1, 0.505, 0.5))
    expect(edgeDiff(s1, s2)).toBeLessThan(0.25)
    expect(frameDiff(s1, s2)).toBeLessThan(0.06)
  })

  it('recognises crossfade blend frames', () => {
    expect(isBlend(sig(a), sig(b), sig(blend(a, b, 0.5)))).toBe(true)
    expect(isBlend(sig(a), sig(b), sig(blend(a, solid(0), 0.5)))).toBe(false)
    expect(isBlend(sig(a), sig(b), sig(render(makeSlide(9))))).toBe(false)
  })

  it('flags blank frames but not real slides', () => {
    expect(isBlank(sig(solid(0)))).toBe(true)
    expect(isBlank(sig(solid(255)))).toBe(true)
    expect(isBlank(sig(noisy(solid(10), 3, 1)))).toBe(true)
    expect(isBlank(sig(a))).toBe(false)
  })

  it('measures sharpness (variance of Laplacian)', () => {
    const sharp = new Float32Array(64 * 64).map((_, i) => ((i % 64 >> 2) + (i >> 8)) % 2 ? 255 : 0)
    const blurred = new Float32Array(64 * 64).map((_, i) => 128 + 20 * Math.sin(i / 50))
    expect(laplacianVariance(sharp, 64, 64)).toBeGreaterThan(laplacianVariance(blurred, 64, 64) * 10)
  })
})
