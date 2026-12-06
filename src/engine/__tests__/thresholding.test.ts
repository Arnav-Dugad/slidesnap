import { describe, expect, it } from 'vitest'
import { adaptiveThreshold, mad, median, presetFor, PRESETS, sensitivityParams } from '../stats'

describe('robust statistics', () => {
  it('median of odd/even arrays', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBe(0)
  })

  it('MAD ignores outliers', () => {
    const v = [1, 1, 2, 2, 4, 6, 9]
    expect(mad(v)).toBe(1)
    expect(mad([...v, 1000])).toBeLessThanOrEqual(2)
  })

  it('threshold sits above noise but below cuts', () => {
    const series = Array.from({ length: 300 }, (_, i) => 0.01 + 0.004 * Math.sin(i * 1.7))
    for (const i of [50, 120, 200]) series[i] = 0.6
    const T = adaptiveThreshold(series, 8, 0.05)
    expect(T).toBeGreaterThan(0.02)
    expect(T).toBeLessThan(0.6)
  })

  it('respects the floor on perfectly still video', () => {
    expect(adaptiveThreshold(new Array(100).fill(0), 8, 0.1)).toBe(0.1)
  })

  it('sensitivity is monotonic: higher = lower threshold', () => {
    const lo = sensitivityParams(0.1)
    const hi = sensitivityParams(0.9)
    expect(hi.k).toBeLessThan(lo.k)
    expect(hi.floor).toBeLessThan(lo.floor)
  })

  it('maps preset values back to keys', () => {
    expect(presetFor(PRESETS.balanced.value)).toBe('balanced')
    expect(presetFor(0.42)).toBeNull()
  })
})
