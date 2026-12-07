/**
 * Recent sessions in IndexedDB (idb-keyval). Image blobs are stored once per
 * key so re-saving a session after edits only rewrites a small record.
 */
import type { Insight } from '../ai/insight'
import { createStore, del, get, set, keys } from 'idb-keyval'
import type { Analysis, RunInfo } from '../engine/slides'
import type { VideoMeta } from '../worker/protocol'
import { useApp, type ManualSlide, type SlideImage } from './app'
import { toast } from './ui'

const store = createStore('slidesnap', 'kv')
const MAX_SESSIONS = 8

export interface SessionSummary {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  slideCount: number
  duration: number
  /** File size, to recognise a re-run of the same video (absent on old records). */
  size?: number
  thumb: Blob | null
}

type StoredImage = Omit<SlideImage, 'thumbUrl'>

interface SessionRecord {
  id: string
  meta: VideoMeta
  poster: Blob | null
  sensitivity: number
  analysis: { threshold: number; noise: number; fps: number; d1: Float32Array; times: Float32Array; contentMode?: boolean; layout?: Analysis['layout'] }
  runs: RunInfo[]
  imageKeys: string[]
  manual: Array<Omit<ManualSlide, 'image'>>
  removed: string[]
  order: string[] | null
  showDuplicates: boolean
  /** Whether the saved images were cropped (absent on old records). */
  smartCrop?: boolean
  /** AI descriptions per slide id. */
  insights?: Record<string, Insight>
}

const written = new Set<string>()

async function listRaw(): Promise<SessionSummary[]> {
  return (await get<SessionSummary[]>('sessions', store)) ?? []
}

export async function listSessions(): Promise<SessionSummary[]> {
  return (await listRaw()).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveCurrentSession(): Promise<void> {
  const s = useApp.getState()
  if (!s.sessionId || !s.meta || !s.analysis || s.fromHistory) return
  const id = s.sessionId
  try {
    // Images (each written once).
    const allImages: Record<string, SlideImage> = { ...s.images }
    for (const m of s.manual) allImages[m.id] = m.image
    for (const [key, img] of Object.entries(allImages)) {
      const k = `img:${id}:${key}`
      if (written.has(k)) continue
      const { thumbUrl: _omit, ...stored } = img
      void _omit
      await set(k, stored satisfies StoredImage, store)
      written.add(k)
    }
    const poster = s.posterUrl ? await fetch(s.posterUrl).then((r) => r.blob()).catch(() => null) : null
    const rec: SessionRecord = {
      id,
      meta: s.meta,
      poster,
      sensitivity: s.sensitivity,
      analysis: { threshold: s.analysis.threshold, noise: s.analysis.noise, fps: s.analysis.fps, d1: s.analysis.d1, times: s.analysis.times, contentMode: s.analysis.contentMode, layout: s.analysis.layout },
      runs: s.runs,
      imageKeys: Object.keys(allImages),
      manual: s.manual.map(({ id: mid, t }) => ({ id: mid, t })),
      removed: s.removed,
      order: s.order,
      showDuplicates: s.showDuplicates,
      smartCrop: s.smartCrop,
      insights: (await import('./ai')).useAi.getState().insights,
    }
    await set(`session:${id}`, rec, store)
    const firstRun = allImages[s.runs[0]?.key] ? s.runs[0] : s.runs.find((r) => allImages[r.key])
    const summary: SessionSummary = {
      id,
      name: s.meta.name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      slideCount: s.runs.filter((r) => r.duplicateOf === null).length + s.manual.length - s.removed.length,
      duration: s.meta.duration,
      size: s.meta.size,
      thumb: firstRun ? allImages[firstRun.key].thumb : null,
    }
    let list = await listRaw()
    // A re-run of the same video replaces its older session.
    for (const old of list.filter((x) => x.id !== id && x.name === summary.name && x.size === summary.size && x.duration === summary.duration)) {
      await deleteSession(old.id)
    }
    list = await listRaw()
    const existing = list.find((x) => x.id === id)
    if (existing) summary.createdAt = existing.createdAt
    const next = [summary, ...list.filter((x) => x.id !== id)].sort((a, b) => b.updatedAt - a.updatedAt)
    for (const old of next.slice(MAX_SESSIONS)) await deleteSession(old.id)
    await set('sessions', next.slice(0, MAX_SESSIONS), store)
  } catch (e) {
    console.warn('Saving session failed', e)
    if ((e as DOMException)?.name === 'QuotaExceededError')
      toast({ kind: 'error', title: 'Browser storage is full', body: 'This session wasn’t saved to history. Delete old sessions to free space.' })
  }
}

export async function deleteSession(id: string): Promise<void> {
  await del(`session:${id}`, store)
  for (const k of await keys(store)) if (typeof k === 'string' && k.startsWith(`img:${id}:`)) await del(k, store)
  await set('sessions', (await listRaw()).filter((x) => x.id !== id), store)
}

export async function clearHistory(): Promise<void> {
  for (const s of await listRaw()) await deleteSession(s.id)
}

export async function openSession(id: string): Promise<boolean> {
  const rec = await get<SessionRecord>(`session:${id}`, store)
  if (!rec) return false
  const images: Record<string, SlideImage> = {}
  for (const key of rec.imageKeys) {
    const img = await get<StoredImage>(`img:${id}:${key}`, store)
    if (img) images[key] = { ...img, thumbUrl: URL.createObjectURL(img.thumb) }
  }
  useApp.getState().reset()
  useApp.setState({
    stage: 'results',
    fromHistory: true,
    sessionId: rec.id,
    meta: rec.meta,
    mode: rec.meta.decoder,
    posterUrl: rec.poster ? URL.createObjectURL(rec.poster) : null,
    sensitivity: rec.sensitivity,
    analysis: { contentMode: false, layout: null, ...rec.analysis, runs: rec.runs },
    runs: rec.runs,
    images,
    manual: rec.manual.filter((m) => images[m.id]).map((m) => ({ ...m, image: images[m.id] })),
    removed: rec.removed,
    order: rec.order,
    showDuplicates: rec.showDuplicates,
    smartCrop: rec.smartCrop ?? Object.values(images).some((i) => i.crop),
    finishedAt: 0,
  })
  ;(await import('./ai')).useAi.getState().load(rec.insights ?? {})
  return true
}

/** Store AI descriptions with a saved session. */
export async function saveInsights(id: string, insights: Record<string, Insight>): Promise<void> {
  const rec = await get<SessionRecord>(`session:${id}`, store)
  if (rec) await set(`session:${id}`, { ...rec, insights }, store)
}

// Keep the saved session in sync with edits (debounced).
let timer: ReturnType<typeof setTimeout> | undefined
useApp.subscribe((s, prev) => {
  if (s.stage !== 'results' || s.fromHistory || !s.sessionId) return
  if (s.runs === prev.runs && s.images === prev.images && s.removed === prev.removed && s.order === prev.order && s.manual === prev.manual) return
  clearTimeout(timer)
  timer = setTimeout(() => void saveCurrentSession(), 1500)
})
