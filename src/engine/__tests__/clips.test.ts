import { describe, expect, it } from 'vitest'
import { analyze } from '../slides'
import { buildVideo, type Step } from './synthetic'

const kinds = (steps: Step[]) => analyze(buildVideo(steps), { sensitivity: 0.5 }).runs.map((r) => (r.video ? 'video' : 'photo'))

describe('video clips in a slideshow', () => {
  it('keeps each clip whole and still finds the cuts between photos', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 1, sec: 3 },
      { kind: 'cut' },
      { kind: 'clip', scene: 2, sec: 5 },
      { kind: 'cut' },
      { kind: 'hold', slide: 3, sec: 3 },
      { kind: 'cut' },
      { kind: 'hold', slide: 4, sec: 2 },
      { kind: 'cut' },
      { kind: 'clip', scene: 5, sec: 4, tripod: true },
      { kind: 'cut' },
      { kind: 'hold', slide: 6, sec: 2.5 },
    ]
    expect(kinds(steps)).toEqual(['photo', 'video', 'photo', 'photo', 'video', 'photo'])
  })

  it('does not raise the cut threshold with the footage', () => {
    // Most of this video is footage; the photo cuts must still be found.
    const steps: Step[] = [
      { kind: 'clip', scene: 7, sec: 8 },
      { kind: 'cut' },
      { kind: 'hold', slide: 8, sec: 2 },
      { kind: 'cut' },
      { kind: 'hold', slide: 9, sec: 2 },
      { kind: 'cut' },
      { kind: 'clip', scene: 10, sec: 8 },
    ]
    expect(kinds(steps)).toEqual(['video', 'photo', 'photo', 'video'])
  })

  it('keeps a Ken Burns pan a photo, even a fast one after a crossfade', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 11, sec: 3 },
      { kind: 'crossfade', sec: 0.8 },
      { kind: 'hold', slide: 12, sec: 5, kenBurns: true, pan: 5 },
      { kind: 'cut' },
      { kind: 'hold', slide: 13, sec: 3 },
    ]
    expect(kinds(steps)).toEqual(['photo', 'photo', 'photo'])
  })

  it('does not take a slow crossfade for a clip', () => {
    const steps: Step[] = [
      { kind: 'hold', slide: 14, sec: 3 },
      { kind: 'crossfade', sec: 2.4 },
      { kind: 'hold', slide: 15, sec: 3 },
    ]
    expect(kinds(steps)).toEqual(['photo', 'photo'])
  })
})
