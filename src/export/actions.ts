import type { Slide } from '../store/app'
import { toast } from '../store/ui'
import { EXT, encodeImage, type EncodeOptions } from './encode'
import { expandTemplate, uniqueNames } from './filename'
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
}

function names(slides: Slide[], videoName: string, s: ExportSettings) {
  return uniqueNames(
    slides.map((sl, i) =>
      expandTemplate(s.template, {
        name: videoName,
        index: sl.number ?? i + 1,
        total: slides.length,
        start: sl.start,
        end: sl.end,
        t: sl.t,
        width: sl.image?.width ?? 0,
        height: sl.image?.height ?? 0,
      }),
    ),
  ).map((n) => `${n}.${EXT[s.format]}`)
}

export async function downloadSingle(slide: Slide, videoName: string, s: ExportSettings) {
  if (!slide.image) return
  const blob = await encodeImage(slide.image.blob, s)
  saveBlob(blob, names([slide], videoName, s)[0])
}

export async function downloadZip(slides: Slide[], videoName: string, s: ExportSettings, onProgress: (f: number) => void) {
  const ready = slides.filter((x) => x.image)
  const fileNames = names(ready, videoName, s)
  const files: Array<{ name: string; blob: Blob }> = []
  for (let i = 0; i < ready.length; i++) {
    files.push({ name: fileNames[i], blob: await encodeImage(ready[i].image!.blob, s) })
    onProgress(((i + 1) / ready.length) * 0.8)
  }
  const zip = await makeZip(files, (d) => onProgress(0.8 + 0.2 * (d / files.length)))
  saveBlob(zip, `${videoName.replace(/\.[^.]+$/, '')}_slides.zip`)
}

export async function downloadFiles(slides: Slide[], videoName: string, s: ExportSettings, onProgress: (f: number) => void) {
  const ready = slides.filter((x) => x.image)
  const fileNames = names(ready, videoName, s)
  for (let i = 0; i < ready.length; i++) {
    saveBlob(await encodeImage(ready[i].image!.blob, s), fileNames[i])
    onProgress((i + 1) / ready.length)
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
