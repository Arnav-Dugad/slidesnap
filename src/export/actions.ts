import type { Slide } from '../store/app'
import { toast } from '../store/ui'
import { insightDate, type Insight } from '../ai/insight'
import { useAi } from '../store/ai'
import { formatTime } from '../lib/format'
import { exportClip } from './clips'
import { withExif, type PhotoMeta } from './exif'
import { EXT, encodeImage, type EncodeOptions } from './encode'
import { expandTemplate, templateFor, uniqueNames } from './filename'
import { makePdf } from './pdf'
import { makeZip } from './zip'

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export async function copySlide(slide: Slide) {
  if (!slide.image) return
  try {
    if (!('ClipboardItem' in window)) throw new Error('unsupported')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': slide.image.blob })])
    toast({ kind: 'success', title: 'Copied to clipboard', body: slide.number ? `Slide #${slide.number}` : undefined })
  } catch {
    toast({ kind: 'error', title: 'Couldn’t copy the image', body: 'Your browser blocked clipboard access. Try downloading instead.' })
  }
}

export interface ExportSettings extends EncodeOptions {
  template: string
  /** Video clips: export the clip itself, or one still frame like a photo. */
  clips: 'video' | 'still'
  /** Also write AI-estimated years as the date taken (not just date stamps and dates set by hand). */
  estimatedDates: boolean
}

const insightOf = (slide: Slide): Insight | undefined => useAi.getState().insights[slide.id]

/** Is this AI date reliable enough to write as the date taken? */
export function trustedDate(i: Insight | undefined, s: Pick<ExportSettings, 'estimatedDates'>): boolean {
  if (!i?.year) return false
  return i.date_source === 'stamp' || i.date_reasoning === 'Set by hand.' || s.estimatedDates
}

/** EXIF fields for a photo from its AI description. */
function photoMeta(i: Insight | undefined, s: ExportSettings): PhotoMeta {
  if (!i) return {}
  return { date: trustedDate(i, s) ? { year: i.year, month: i.month, day: i.day } : null, title: i.title, description: i.caption, tags: i.tags }
}

/** File names without extension. */
function baseNames(slides: Slide[], videoName: string, s: ExportSettings) {
  return uniqueNames(
    slides.map((sl, i) =>
      expandTemplate(templateFor(s.template, !!insightOf(sl)), {
        name: videoName,
        index: sl.number ?? i + 1,
        total: slides.length,
        start: sl.start,
        end: sl.end,
        t: sl.t,
        width: sl.image?.width ?? 0,
        height: sl.image?.height ?? 0,
        title: insightOf(sl)?.title,
        taken: insightDate(insightOf(sl)),
      }),
    ),
  )
}

/** Will this slide be exported as a video file? (Needs the source video, which reopened sessions don't have.) */
export const asClip = (slide: Slide, s: Pick<ExportSettings, 'clips'>, file: File | null) => slide.video && s.clips === 'video' && !!file

/** Encode one slide: its image, or its clip cut from the source video. */
async function render(slide: Slide, base: string, s: ExportSettings, file: File | null, onProgress?: (p: number) => void) {
  if (asClip(slide, s, file)) {
    const c = slide.image?.crop ?? null
    const clip = await exportClip(file!, slide.start, slide.end, c, onProgress)
    return { name: `${base}.${clip.ext}`, blob: clip.blob }
  }
  let blob = await encodeImage(slide.image!.blob, s)
  // Dates, titles and tags travel inside JPEGs (photo libraries read them).
  if (s.format === 'jpeg') blob = await withExif(blob, photoMeta(insightOf(slide), s))
  onProgress?.(1)
  return { name: `${base}.${EXT[s.format]}`, blob }
}

/** Work per slide, for progress: a clip costs about as much as 8 photos per second of video. */
const weight = (slide: Slide, s: ExportSettings, file: File | null) => (asClip(slide, s, file) ? 1 + 8 * slide.duration : 1)

/** Render slides in order, reporting overall progress (0..1). */
async function* renderAll(slides: Slide[], videoName: string, s: ExportSettings, file: File | null, onProgress: (f: number) => void) {
  const names = baseNames(slides, videoName, s)
  const weights = slides.map((x) => weight(x, s, file))
  const total = weights.reduce((a, b) => a + b, 0)
  let done = 0
  for (let i = 0; i < slides.length; i++) {
    yield await render(slides[i], names[i], s, file, (p) => onProgress((done + weights[i] * p) / total))
    done += weights[i]
    onProgress(done / total)
  }
}

export async function downloadSingle(slide: Slide, videoName: string, s: ExportSettings, file: File | null) {
  if (!slide.image) return
  const out = await render(slide, baseNames([slide], videoName, s)[0], s, file)
  saveBlob(out.blob, out.name)
}

/** Download one slide from the UI (a clip shows progress; errors become a toast). */
export async function downloadSlide(slide: Slide) {
  const { useApp } = await import('../store/app')
  const { useExportSettings } = await import('../store/exportSettings')
  const { meta, file } = useApp.getState()
  const settings = useExportSettings.getState()
  const clip = asClip(slide, settings, file)
  const tid = clip ? toast({ kind: 'info', title: 'Saving clip…', body: `${Math.round(slide.duration)} s of video, cropped and re-encoded on your device.` }, 0) : 0
  try {
    await downloadSingle(slide, meta?.name ?? 'video', settings, file)
  } catch (e) {
    toast({ kind: 'error', title: clip ? 'Couldn’t export the clip' : 'Download failed', body: (e as Error).message })
  } finally {
    if (tid) (await import('../store/ui')).useUi.getState().dismissToast(tid)
  }
}

export async function downloadZip(slides: Slide[], videoName: string, s: ExportSettings, file: File | null, onProgress: (f: number) => void) {
  const ready = slides.filter((x) => x.image)
  const files: Array<{ name: string; blob: Blob }> = []
  for await (const f of renderAll(ready, videoName, s, file, (p) => onProgress(p * 0.9))) files.push(f)
  files.push(...descriptionFiles(ready, files.map((f) => f.name)))
  const zip = await makeZip(files, (d) => onProgress(0.9 + 0.1 * (d / files.length)))
  saveBlob(zip, `${videoName.replace(/\.[^.]+$/, '')}_slides.zip`)
}

/** photos.csv and photos.json with the AI descriptions (when there are any). */
function descriptionFiles(slides: Slide[], names: string[]): Array<{ name: string; blob: Blob }> {
  const rows = slides.map((sl, i) => ({ sl, name: names[i], ai: insightOf(sl) })).filter((r) => r.ai)
  if (!rows.length) return []
  const json = rows.map(({ sl, name, ai }) => ({
    file: name,
    kind: sl.video ? 'video' : 'photo',
    title: ai!.title,
    caption: ai!.caption,
    date: insightDate(ai) || null,
    date_source: ai!.date_reasoning === 'Set by hand.' ? 'manual' : ai!.date_source,
    date_stamp: ai!.date_text || null,
    date_confidence: ai!.date_confidence,
    people: ai!.people,
    setting: ai!.setting,
    occasion: ai!.occasion || null,
    tags: ai!.tags,
    in_video: `${formatTime(sl.start, true)}-${formatTime(sl.end, true)}`,
    model: ai!.model,
  }))
  const cell = (v: unknown) => {
    const t = Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v)
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const cols = Object.keys(json[0]) as Array<keyof (typeof json)[0]>
  const csv = [cols.join(','), ...json.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n')
  return [
    // A BOM so Excel reads the UTF-8 captions correctly.
    { name: 'photos.csv', blob: new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv' }) },
    { name: 'photos.json', blob: new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }) },
  ]
}

export async function downloadFiles(slides: Slide[], videoName: string, s: ExportSettings, file: File | null, onProgress: (f: number) => void) {
  const ready = slides.filter((x) => x.image)
  for await (const f of renderAll(ready, videoName, s, file, onProgress)) {
    saveBlob(f.blob, f.name)
    // Browsers throttle bursts of downloads.
    await new Promise((r) => setTimeout(r, 250))
  }
}

export async function downloadPdf(slides: Slide[], videoName: string, s: Pick<ExportSettings, 'quality' | 'maxWidth'>, onProgress: (f: number) => void) {
  const ready = slides.filter((x) => x.image)
  const pages = []
  for (let i = 0; i < ready.length; i++) {
    const jpg = await encodeImage(ready[i].image!.blob, { format: 'jpeg', quality: s.quality, maxWidth: s.maxWidth })
    const bmp = await createImageBitmap(jpg)
    pages.push({ jpeg: new Uint8Array(await jpg.arrayBuffer()), width: bmp.width, height: bmp.height })
    bmp.close()
    onProgress((i + 1) / ready.length)
  }
  saveBlob(makePdf(pages, videoName), `${videoName.replace(/\.[^.]+$/, '')}_slides.pdf`)
}
