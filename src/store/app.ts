import { create } from 'zustand'
import { VideoElementSource } from '../decode/fallback'
import type { RunInfo, Analysis } from '../engine/slides'
import { PRESETS } from '../engine/stats'
import { formatEta } from '../lib/format'
import { EngineClient, EngineError } from '../worker/client'
import type { CropPlan, DecoderKind, GrabbedImage, GrabItem, VideoMeta } from '../worker/protocol'
import { toast, useUi } from './ui'

export type Stage = 'landing' | 'loading' | 'processing' | 'results' | 'error'

export interface SlideImage extends GrabbedImage {
  thumbUrl: string
}

export interface Slide {
  id: string
  /** Display number among unique slides (duplicates have none). */
  number: number | null
  start: number
  end: number
  duration: number
  /** Time of the captured frame. */
  t: number
  confidence: number
  motion: boolean
  /** A video clip playing in the slideshow (exported as a video file). */
  video: boolean
  manual: boolean
  duplicateOf: string | null
  duplicateOfNumber: number | null
  image: SlideImage | null
  runIndex: number | null
}

export interface ProgressState {
  phase: 'scan' | 'grab'
  done: number
  total: number
  rate: number
  rateLabel: string
  startedAt: number
  eta: number
  samples: number
}

export interface AppError {
  title: string
  body: string
  hints: string[]
  /** Offer "Reload page" as the main way out. */
  reload?: boolean
}

export interface ManualSlide {
  id: string
  t: number
  image: SlideImage
}

interface AppState {
  stage: Stage
  file: File | null
  meta: VideoMeta | null
  posterUrl: string | null
  mode: DecoderKind | null
  error: AppError | null
  progress: ProgressState | null
  paused: boolean
  live: Array<{ id: number; t: number; url: string }>
  analysis: Analysis | null
  runs: RunInfo[]
  edited: boolean
  sensitivity: number
  sampleFps: number
  smartCrop: boolean
  images: Record<string, SlideImage>
  pending: Record<string, true>
  manual: ManualSlide[]
  removed: string[]
  order: string[] | null
  showDuplicates: boolean
  selection: string[]
  sessionId: string | null
  fromHistory: boolean
  /** Bumps when processing completes (drives the celebration). */
  finishedAt: number

  loadFile: (f: File) => Promise<void>
  pause: () => void
  resume: () => void
  cancel: () => void
  reset: () => void
  setSensitivity: (v: number) => Promise<void>
  setSmartCrop: (v: boolean) => Promise<void>
  setSampleFps: (v: number) => void
  rescan: () => Promise<void>
  moveBoundary: (runIndex: number, timeSec: number) => Promise<void>
  removeBoundary: (runIndex: number) => Promise<void>
  addManual: (t: number, bitmap: ImageBitmap) => Promise<void>
  removeSlides: (ids: string[]) => void
  restoreSlides: (ids: string[]) => void
  setOrder: (ids: string[]) => void
  setShowDuplicates: (v: boolean) => void
  setSelection: (ids: string[]) => void
}

let client: EngineClient | null = null
let fallback: VideoElementSource | null = null
let pauseResolvers: Array<() => void> = []
let cancelled = false
let grabToken = 0

const SMART_CROP_KEY = 'slidesnap:smartCrop'
/** The user's explicit Smart crop choice, if they ever made one. */
function smartCropPref(): 'on' | 'off' | null {
  try {
    const v = localStorage.getItem(SMART_CROP_KEY)
    return v === 'on' || v === 'off' ? v : null
  } catch {
    return null
  }
}

const urls = new Set<string>()
function objectUrl(b: Blob): string {
  const u = URL.createObjectURL(b)
  urls.add(u)
  return u
}
function revokeAll() {
  urls.forEach((u) => URL.revokeObjectURL(u))
  urls.clear()
}

function teardown() {
  cancelled = true
  grabToken++
  pauseResolvers.splice(0).forEach((r) => r())
  client?.terminate()
  client = null
  fallback?.dispose()
  fallback = null
}

const initial = {
  stage: 'landing' as Stage,
  file: null,
  meta: null,
  posterUrl: null,
  mode: null,
  error: null,
  progress: null,
  paused: false,
  live: [],
  analysis: null,
  runs: [],
  edited: false,
  images: {},
  pending: {},
  manual: [],
  removed: [],
  order: null,
  selection: [],
  sessionId: null,
  fromHistory: false,
}

function friendlyError(err: unknown, file: File): AppError {
  const reason = (err as Error)?.message ?? String(err)
  const code = err instanceof EngineError ? err.code : ''
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const cmd = `ffmpeg -i "${file.name}" -c:v libx264 -pix_fmt yuv420p -an slides.mp4`
  if (code === 'load')
    return {
      title: 'SlideSnap needs a reload',
      body: 'This tab couldn’t start its processing engine. Usually that means SlideSnap was updated while the tab was open. Reloading fixes it; nothing about your video is the problem.',
      hints: ['If it happens again after reloading, check your connection: the first visit downloads the app.'],
      reload: true,
    }
  if (code === 'worker' || code === 'internal')
    return {
      title: 'Processing stopped unexpectedly',
      body: `The engine stopped while working on this video. (${reason})`,
      hints: [
        'Reload the page and try again.',
        'A very long or very high-resolution video can run out of memory: close other tabs, or try a shorter clip.',
      ],
      reload: true,
    }
  if (/no video track/i.test(reason))
    return { title: 'No video track found', body: 'This file doesn’t seem to contain any video, only audio or metadata.', hints: ['Check that you picked the right file.'] }
  if (/moov|truncated|corrupt|index|past the end/i.test(reason))
    return {
      title: 'This file looks damaged',
      body: 'The video index is missing or the file is cut short. This often happens with recordings that were interrupted.',
      hints: ['Re-export or re-download the video.', `Try repairing it with ffmpeg: ffmpeg -i "${file.name}" -c copy fixed.mp4`],
    }
  return {
    title: 'This browser can’t decode this video',
    body: `The codec${ext ? ` in this .${ext} file` : ''} isn’t supported here. (${reason})`,
    hints: [
      'Try the latest Chrome or Edge: they decode H.264, HEVC, VP9 and AV1 in hardware.',
      `Or convert it to H.264 with ffmpeg: ${cmd}`,
      'HandBrake (free) with the “Fast 1080p30” preset works too.',
    ],
  }
}

export const useApp = create<AppState>((set, get) => {
  const params = () => ({ sensitivity: get().sensitivity })

  const waitIfPaused = (): Promise<void> | null => (get().paused && !cancelled ? new Promise((r) => pauseResolvers.push(r)) : null)

  function addImage(img: GrabbedImage) {
    const image: SlideImage = { ...img, thumbUrl: objectUrl(img.thumb) }
    set((s) => {
      const pending = { ...s.pending }
      delete pending[img.key]
      return { images: { ...s.images, [img.key]: image }, pending }
    })
  }

  /** How captured frames are cropped: Smart crop on/off, and to what. */
  function cropPlan(): CropPlan {
    const { smartCrop, analysis } = get()
    return { enabled: smartCrop, content: !!analysis?.contentMode, layout: analysis?.layout ?? null }
  }

  /** Grab full-resolution images for any run that doesn't have one yet. */
  async function grabMissing(reportProgress: boolean) {
    const { runs, images, pending } = get()
    const crop = cropPlan()
    const items: GrabItem[] = runs
      .filter((r) => !images[r.key] && !pending[r.key])
      .map((r) => ({ key: r.key, times: r.candidates, ref: r.repIdx, motion: r.motion, box: r.box }))
    if (!items.length || !client) return
    const token = ++grabToken
    set((s) => ({ pending: { ...s.pending, ...Object.fromEntries(items.map((i) => [i.key, true as const])) } }))
    const started = performance.now()
    if (reportProgress)
      set({
        progress: {
          phase: 'grab',
          done: 0,
          total: items.length,
          rate: 0,
          rateLabel: 'starting…',
          startedAt: started,
          eta: Infinity,
          samples: get().analysis?.times.length ?? 0,
        },
      })
    let done = 0
    const onImage = (img: GrabbedImage | null, key: string) => {
      if (token !== grabToken) return
      done++
      if (img) addImage(img)
      else
        set((s) => {
          const pending = { ...s.pending }
          delete pending[key]
          return { pending }
        })
      if (reportProgress) {
        const secs = (performance.now() - started) / 1000
        const rate = done / Math.max(0.001, secs)
        set({
          progress: {
            phase: 'grab',
            done,
            total: items.length,
            rate,
            rateLabel: `${rate.toFixed(1)} pictures/s`,
            startedAt: started,
            eta: (items.length - done) / Math.max(0.001, rate),
            samples: get().analysis?.times.length ?? 0,
          },
        })
      }
    }
    try {
      if (fallback) await fallback.grab(items, client, crop, onImage, () => token !== grabToken)
      else await client.grab(items, crop, onImage)
    } finally {
      if (token === grabToken) set({ pending: {} })
    }
  }

  async function reanalyze() {
    if (!client) return
    const analysis = await client.analyze(params())
    set({ analysis, runs: analysis.runs, edited: false, order: null })
    await grabMissing(false)
  }

  async function runPipeline(file: File) {
    const ui = useUi.getState()
    cancelled = false
    client = new EngineClient()
    const opened = await client.open(file)
    let meta: VideoMeta
    let poster: Blob | undefined = opened.poster
    if (opened.mode === 'webcodecs') {
      meta = opened.meta as VideoMeta
    } else {
      try {
        fallback = await VideoElementSource.open(file)
      } catch (e) {
        throw new EngineError(opened.reason ? `${opened.reason}; playback also failed: ${(e as Error).message}` : (e as Error).message, 'unsupported')
      }
      poster = await fallback.poster()
      meta = {
        name: file.name,
        size: file.size,
        type: file.type,
        duration: fallback.duration,
        width: fallback.video.videoWidth,
        height: fallback.video.videoHeight,
        fps: opened.meta.fps ?? null,
        codec: opened.meta.codec ?? null,
        bitrate: opened.meta.bitrate ?? (fallback.duration ? (file.size * 8) / fallback.duration : null),
        container: opened.meta.container ?? (file.name.split('.').pop()?.toUpperCase() || 'Video'),
        decoder: 'video-element',
      }
    }
    if (cancelled) return
    set({ meta, mode: opened.mode, posterUrl: poster ? objectUrl(poster) : null, stage: 'processing' })
    ui.announce(`Processing ${file.name}`)

    // ── Pass 1 ──
    const started = performance.now()
    let lastAnnounce = 0
    const onLive = (t: { id: number; t: number; blob: Blob }) =>
      set((s) => ({ live: [...s.live, { id: t.id, t: t.t, url: objectUrl(t.blob) }] }))
    const report = (done: number, total: number, samples: number, rate: number, label: string) => {
      const eta = rate > 0 ? (total - done) / rate : Infinity
      set({ progress: { phase: 'scan', done, total, rate, rateLabel: label, startedAt: started, eta, samples } })
      const pct = Math.floor((done / Math.max(1, total)) * 10) * 10
      if (pct >= lastAnnounce + 20) {
        lastAnnounce = pct
        ui.announce(`Scanning ${pct}%, ${formatEta(eta)}`)
      }
    }
    const fps = get().sampleFps
    if (fallback) {
      await fallback.scan(fps, client, {
        onProgress: (done, total) => {
          const secs = (performance.now() - started) / 1000
          const rate = done / Math.max(0.001, secs)
          report(done, total, done, rate, `${rate.toFixed(1)} frames/s`)
        },
        onLive,
        isCancelled: () => cancelled,
        pauseGate: waitIfPaused,
      })
    } else {
      await client.scan(
        fps,
        (p) => report(p.done, p.total, p.samples, p.decodeFps, `${Math.round(p.decodeFps)} fps decoded`),
        onLive,
      )
    }
    if (cancelled) return

    // ── Analysis ──
    const analysis = await client.analyze(params())
    set({ analysis, runs: analysis.runs })
    // Screen recordings / letterboxed videos: crop to the picture unless the
    // user has made their own choice before.
    const autoCrop = analysis.contentMode && smartCropPref() === null && !get().smartCrop
    if (autoCrop) set({ smartCrop: true })

    // ── Pass 2 ──
    await grabMissing(true)
    if (cancelled) return
    set({ stage: 'results', progress: null, finishedAt: Date.now(), sessionId: crypto.randomUUID() })
    const unique = analysis.runs.filter((r) => r.duplicateOf === null).length
    const dups = analysis.runs.length - unique
    ui.announce(`Done. Found ${unique} unique pictures${dups ? ` and ${dups} duplicates` : ''}.`)
    if (autoCrop)
      toast(
        {
          kind: 'info',
          title: 'Cropped to the picture',
          body: 'This looks like a screen recording or a letterboxed video, so Smart crop trimmed the surroundings.',
          action: { label: 'Keep full frame', run: () => void get().setSmartCrop(false) },
        },
        6000,
      )
    get().live.forEach((l) => URL.revokeObjectURL(l.url))
    set({ live: [] })
    void import('./history').then((h) => h.saveCurrentSession())
  }

  return {
    ...initial,
    sensitivity: PRESETS.balanced.value,
    sampleFps: 5,
    smartCrop: smartCropPref() === 'on',
    showDuplicates: false,
    finishedAt: 0,

    loadFile: async (file) => {
      teardown()
      revokeAll()
      // An automatic Smart crop from the previous video doesn't carry over.
      set({ ...initial, stage: 'loading', file, smartCrop: smartCropPref() === 'on' })
      try {
        await runPipeline(file)
      } catch (e) {
        if (cancelled || (e instanceof EngineError && e.code === 'cancelled')) return
        console.error(e)
        teardown()
        set({ stage: 'error', error: friendlyError(e, file) })
      }
    },

    pause: () => {
      if (get().paused) return
      set({ paused: true })
      client?.pause()
      useUi.getState().announce('Paused')
    },
    resume: () => {
      set({ paused: false })
      client?.resume()
      pauseResolvers.splice(0).forEach((r) => r())
      useUi.getState().announce('Resumed')
    },
    cancel: () => {
      teardown()
      revokeAll()
      set({ ...initial })
      toast({ kind: 'info', title: 'Extraction cancelled' })
    },
    reset: () => {
      teardown()
      revokeAll()
      set({ ...initial })
    },

    setSensitivity: async (v) => {
      set({ sensitivity: v })
      if (get().stage !== 'results' || !client) return
      const wasEdited = get().edited
      await reanalyze()
      if (wasEdited) toast({ kind: 'info', title: 'Timeline edits were reset', body: 'Changing sensitivity re-detects all cuts.' })
    },

    setSmartCrop: async (v) => {
      if (v === get().smartCrop) return
      localStorage.setItem(SMART_CROP_KEY, v ? 'on' : 'off')
      set({ smartCrop: v })
      if (get().stage !== 'results' || !client) return
      // Images depend on the crop setting: re-grab everything.
      set({ images: {} })
      await grabMissing(false)
    },

    setSampleFps: (v) => set({ sampleFps: v }),

    rescan: async () => {
      const f = get().file
      if (f) await get().loadFile(f)
    },

    moveBoundary: async (i, timeSec) => {
      const { analysis, runs } = get()
      if (!analysis || !client || i < 0 || i >= runs.length - 1) return
      const times = analysis.times
      let idx = 0
      while (idx < times.length - 1 && times[idx + 1] <= timeSec) idx++
      const a = runs[i]
      const b = runs[i + 1]
      const split = Math.max(a.startIdx + 1, Math.min(b.endIdx, idx + 1))
      const next = runs.map((r) => ({ startIdx: r.startIdx, endIdx: r.endIdx }))
      next[i] = { startIdx: a.startIdx, endIdx: split - 1 }
      next[i + 1] = { startIdx: split, endIdx: b.endIdx }
      const res = await client.derive(next, params())
      set({ runs: res.runs, edited: true, order: null })
      await grabMissing(false)
    },

    removeBoundary: async (i) => {
      const { runs } = get()
      if (!client || i < 0 || i >= runs.length - 1) return
      const next = runs.map((r) => ({ startIdx: r.startIdx, endIdx: r.endIdx }))
      next.splice(i, 2, { startIdx: runs[i].startIdx, endIdx: runs[i + 1].endIdx })
      const res = await client.derive(next, params())
      set({ runs: res.runs, edited: true, order: null })
      await grabMissing(false)
    },

    addManual: async (t, bitmap) => {
      if (!client) {
        bitmap.close()
        toast({ kind: 'error', title: 'Re-open the video to capture frames' })
        return
      }
      const id = `m-${t.toFixed(3)}`
      const img = await client.encode(id, [{ t, bitmap }], cropPlan())
      if (!img) return
      const image: SlideImage = { ...img, thumbUrl: objectUrl(img.thumb) }
      set((s) => ({ manual: [...s.manual.filter((m) => m.id !== id), { id, t, image }].sort((a, b) => a.t - b.t), order: null }))
      toast({ kind: 'success', title: 'Frame captured', body: `Captured the frame at ${t.toFixed(2)}s` })
    },

    removeSlides: (ids) =>
      set((s) => ({
        removed: [...new Set([...s.removed, ...ids])],
        selection: s.selection.filter((x) => !ids.includes(x)),
      })),
    restoreSlides: (ids) => set((s) => ({ removed: s.removed.filter((x) => !ids.includes(x)) })),
    setOrder: (ids) => set({ order: ids }),
    setShowDuplicates: (v) => set({ showDuplicates: v }),
    setSelection: (ids) => set({ selection: ids }),
  }
})

/** Current slides, in display order, with numbering and duplicate labels. */
export function selectSlides(s: Pick<AppState, 'runs' | 'images' | 'manual' | 'removed' | 'order' | 'showDuplicates'>): { all: Slide[]; visible: Slide[] } {
  const auto: Slide[] = s.runs.map((r, i) => {
    const img = s.images[r.key] ?? null
    return {
      id: r.key,
      number: null,
      start: r.start,
      end: r.end,
      duration: r.duration,
      t: img?.t ?? r.repT,
      confidence: r.confidence,
      motion: r.motion,
      video: !!r.video,
      manual: false,
      duplicateOf: r.duplicateOf !== null ? s.runs[r.duplicateOf].key : null,
      duplicateOfNumber: null,
      image: img,
      runIndex: i,
    }
  })
  const manual: Slide[] = s.manual.map((m) => ({
    id: m.id,
    number: null,
    start: m.t,
    end: m.t,
    duration: 0,
    t: m.t,
    confidence: 1,
    motion: false,
    video: false,
    manual: true,
    duplicateOf: null,
    duplicateOfNumber: null,
    image: m.image,
    runIndex: null,
  }))
  const removed = new Set(s.removed)
  let all = [...auto, ...manual].filter((x) => !removed.has(x.id)).sort((a, b) => a.start - b.start || a.t - b.t)
  // A duplicate whose original was removed becomes an original.
  const present = new Set(all.map((x) => x.id))
  for (const x of all) if (x.duplicateOf && !present.has(x.duplicateOf)) x.duplicateOf = null
  if (s.order) {
    const pos = new Map(s.order.map((id, i) => [id, i]))
    all = [...all].sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9) || a.start - b.start)
  }
  let n = 0
  const numbers = new Map<string, number>()
  for (const x of all)
    if (!x.duplicateOf) {
      x.number = ++n
      numbers.set(x.id, n)
    }
  for (const x of all) if (x.duplicateOf) x.duplicateOfNumber = numbers.get(x.duplicateOf) ?? null
  return { all, visible: s.showDuplicates ? all : all.filter((x) => !x.duplicateOf) }
}

/** Expose the active video element source (fallback mode) for frame capture. */
export function getFallback() {
  return fallback
}

// Dev-only handle for debugging in the browser console.
if (import.meta.env.DEV) (globalThis as unknown as { __slidesnap?: typeof useApp }).__slidesnap = useApp
