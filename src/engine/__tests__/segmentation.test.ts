import { describe, expect, it } from 'vitest'
import { analyze } from '../slides'
import { buildVideo, slideCount, type Step } from './synthetic'

const run = (steps: Step[], sensitivity = 0.5, fps = 5) => analyze(buildVideo(steps, fps), { sensitivity })
const unique = (a: ReturnType<typeof analyze>) => a.runs.filter((r) => r.duplicateOf === null)

describe('segmentation scenarios', () => {
  it('hard cuts', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 1, sec: 3 },
      { kind: 'cut' },
      { kind: 'hold', slide: 2, sec: 3 },
      { kind: 'cut' },
      { kind: 'hold', slide: 3, sec: 3 },
    ]
    const a = run(steps)
    expect(a.runs).toHaveLength(3)
    expect(a.runs[1].start).toBeCloseTo(3, 0)
    expect(a.runs.every((r) => r.confidence > 0.6)).toBe(true)
  })

  it('crossfades are transitions, not slides', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 1, sec: 3 },
      { kind: 'crossfade', sec: 1 },
      { kind: 'hold', slide: 2, sec: 3 },
      { kind: 'crossfade', sec: 0.4 },
      { kind: 'hold', slide: 3, sec: 3 },
    ]
    expect(run(steps).runs).toHaveLength(3)
  })

  it('slow crossfades (2s) are still single transitions', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 4, sec: 4 },
      { kind: 'crossfade', sec: 2 },
      { kind: 'hold', slide: 5, sec: 4 },
    ]
    expect(run(steps).runs).toHaveLength(2)
  })

  it('varying durations from 0.6s to 20s', () => {
    const durations = [0.6, 20, 1, 5, 0.8, 12]
    const steps: Step[] = []
    durations.forEach((d, i) => {
      if (i) steps.push({ kind: 'cut' })
      steps.push({ kind: 'hold', slide: 20 + i, sec: d })
    })
    const a = run(steps)
    expect(a.runs).toHaveLength(durations.length)
    a.runs.forEach((r, i) => expect(r.duration).toBeCloseTo(durations[i], 0))
  })

  it('Ken Burns drift stays one slide', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 31, sec: 8, kenBurns: true },
      { kind: 'cut' },
      { kind: 'hold', slide: 32, sec: 6 },
      { kind: 'crossfade', sec: 1 },
      { kind: 'hold', slide: 33, sec: 8, kenBurns: true },
    ]
    const a = run(steps)
    expect(a.runs).toHaveLength(3)
    expect(a.runs[0].motion).toBe(true)
    expect(a.runs[1].motion).toBe(false)
  })

  it('crossfade between two moving (Ken Burns) slides', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 41, sec: 8, kenBurns: true },
      { kind: 'crossfade', sec: 1.5 },
      { kind: 'hold', slide: 42, sec: 8, kenBurns: true },
    ]
    expect(run(steps).runs).toHaveLength(2)
  })

  it('fade through black does not create a slide', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 51, sec: 3 },
      { kind: 'fadeBlack', sec: 1.2, holdSec: 1 },
      { kind: 'hold', slide: 52, sec: 3 },
    ]
    expect(run(steps).runs).toHaveLength(2)
  })

  it('push transitions', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 61, sec: 3 },
      { kind: 'push', sec: 0.6 },
      { kind: 'hold', slide: 62, sec: 3 },
    ]
    expect(run(steps).runs).toHaveLength(2)
  })

  it('a repeated slide is flagged as a duplicate', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 71, sec: 3 },
      { kind: 'cut' },
      { kind: 'hold', slide: 72, sec: 3 },
      { kind: 'cut' },
      { kind: 'hold', slide: 73, sec: 3 },
      { kind: 'crossfade', sec: 0.6 },
      { kind: 'hold', slide: 71, sec: 3 },
    ]
    const a = run(steps)
    expect(a.runs).toHaveLength(4)
    expect(a.runs[3].duplicateOf).toBe(0)
    expect(unique(a)).toHaveLength(3)
  })

  it('a long mixed slideshow at three sensitivities', () => {
    const steps: Step[] = []
    const kinds: Step[] = [{ kind: 'cut' }, { kind: 'crossfade', sec: 0.8 }, { kind: 'fadeBlack', sec: 1 }, { kind: 'push', sec: 0.5 }]
    for (let i = 0; i < 16; i++) {
      if (i) steps.push(kinds[i % kinds.length])
      steps.push({ kind: 'hold', slide: 100 + i, sec: 1.5 + ((i * 7) % 9), kenBurns: i % 5 === 3 })
    }
    const sigs = buildVideo(steps, 5)
    for (const s of [0.15, 0.5, 0.9]) expect(analyze(sigs, { sensitivity: s }).runs).toHaveLength(slideCount(steps))
  }, 30_000)

  it('works at a lower sampling rate (3 fps)', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 81, sec: 4 },
      { kind: 'crossfade', sec: 1 },
      { kind: 'hold', slide: 82, sec: 4 },
      { kind: 'cut' },
      { kind: 'hold', slide: 83, sec: 4 },
    ]
    expect(run(steps, 0.5, 3).runs).toHaveLength(3)
  })

  it('a still video is one slide; an empty one has none', () => {
    expect(run([{ kind: 'hold', slide: 90, sec: 10 }]).runs).toHaveLength(1)
    expect(analyze([], { sensitivity: 0.5 }).runs).toHaveLength(0)
  })
})
