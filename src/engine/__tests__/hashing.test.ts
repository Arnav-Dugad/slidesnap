import { describe, expect, it } from 'vitest'
import { dHash, hamming, hashToHex, pHash } from '../hash'
import { computeSignature } from '../signature'
import { makeSlide, noisy, render, H, W } from './synthetic'
import { detectBars } from '../crop'

const gray = (f: Uint8ClampedArray) => computeSignature(f, W, H, 0).gray

describe('perceptual hashing', () => {
  const a = render(makeSlide(11))
  const b = render(makeSlide(12))

  it('hamming distance basics', () => {
    expect(hamming([0, 0], [0, 0])).toBe(0)
    expect(hamming([0xffffffff, 0], [0, 0])).toBe(32)
    expect(hamming([1, 1], [0, 0])).toBe(2)
  })

  it('same slide → near-identical hashes despite noise', () => {
    expect(hamming(dHash(gray(a)), dHash(gray(noisy(a, 8, 5))))).toBeLessThanOrEqual(4)
    expect(hamming(pHash(gray(a)), pHash(gray(noisy(a, 8, 5))))).toBeLessThanOrEqual(4)
  })

  it('different slides → distant hashes', () => {
    expect(hamming(dHash(gray(a)), dHash(gray(b)))).toBeGreaterThan(12)
    expect(hamming(pHash(gray(a)), pHash(gray(b)))).toBeGreaterThan(12)
  })

  it('hex encoding is 16 chars', () => {
    expect(hashToHex(dHash(gray(a)))).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('smart crop', () => {
  it('finds letterbox bars', () => {
    const w = 200
    const h = 120
    const luma = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) luma[y * w + x] = y < 15 || y >= 105 ? 2 : 140 + (x % 7)
    expect(detectBars(luma, w, h)).toEqual({ x: 0, y: 15, w: 200, h: 90 })
  })
  it('finds pillarbox bars', () => {
    const w = 200
    const h = 100
    const luma = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) luma[y * w + x] = x < 25 || x >= 175 ? 0 : 200
    expect(detectBars(luma, w, h)).toEqual({ x: 25, y: 0, w: 150, h: 100 })
  })
  it('leaves full frames and mostly-dark frames alone', () => {
    const w = 100
    const h = 100
    expect(detectBars(new Float32Array(w * h).fill(120), w, h)).toEqual({ x: 0, y: 0, w, h })
    expect(detectBars(new Float32Array(w * h).fill(3), w, h)).toEqual({ x: 0, y: 0, w, h })
  })
})
