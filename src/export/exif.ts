/**
 * Minimal EXIF writer for JPEG: date taken, description, and the Windows
 * title / comment / tags fields (shown in File Explorer's Details pane).
 * Photo libraries (Google Photos, Apple Photos, Windows Photos) sort by the
 * date taken, so photos pulled out of a slideshow land at the right time.
 */

export interface PhotoMeta {
  /** Date taken; month/day 0 = unknown (written as the 1st, at noon). */
  date?: { year: number; month: number; day: number } | null
  title?: string
  description?: string
  tags?: string[]
}

const ASCII = 2
const LONG = 4
const BYTE = 1

interface Entry {
  tag: number
  type: number
  data: Uint8Array // the value bytes (count derives from type)
}

const ascii = (s: string) => {
  // EXIF ASCII is 7-bit; keep it readable rather than mangled.
  const clean = s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '')
  const out = new Uint8Array(clean.length + 1)
  for (let i = 0; i < clean.length; i++) out[i] = clean.charCodeAt(i)
  return out
}
/** Windows XP* tags: UCS-2 little endian, NUL-terminated, type BYTE. */
const ucs2 = (s: string) => {
  const out = new Uint8Array((s.length + 1) * 2)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    out[i * 2] = c & 0xff
    out[i * 2 + 1] = c >> 8
  }
  return out
}
const u32 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff])

function exifDate(d: NonNullable<PhotoMeta['date']>): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${String(d.year).padStart(4, '0')}:${p(d.month || 1)}:${p(d.day || 1)} 12:00:00`
}

/** Serialise one IFD at `offset` (from the TIFF header). Returns its bytes. */
function ifd(entries: Entry[], offset: number, patch?: (bytes: Uint8Array, at: (tag: number) => number) => void): Uint8Array {
  entries.sort((a, b) => a.tag - b.tag)
  const head = 2 + entries.length * 12 + 4
  let dataLen = 0
  for (const e of entries) if (e.data.length > 4) dataLen += e.data.length + (e.data.length & 1)
  const out = new Uint8Array(head + dataLen)
  const view = new DataView(out.buffer)
  view.setUint16(0, entries.length, true)
  let data = head
  const pos = new Map<number, number>()
  entries.forEach((e, i) => {
    const p = 2 + i * 12
    pos.set(e.tag, p)
    view.setUint16(p, e.tag, true)
    view.setUint16(p + 2, e.type, true)
    const count = e.type === LONG ? e.data.length / 4 : e.data.length
    view.setUint32(p + 4, count, true)
    if (e.data.length <= 4) out.set(e.data, p + 8)
    else {
      view.setUint32(p + 8, offset + data, true)
      out.set(e.data, data)
      data += e.data.length + (e.data.length & 1)
    }
  })
  view.setUint32(2 + entries.length * 12, 0, true) // no next IFD
  patch?.(out, (tag) => pos.get(tag)! + 8)
  return out
}

/** The APP1 "Exif" segment for these fields (null when there is nothing to write). */
export function exifSegment(meta: PhotoMeta): Uint8Array | null {
  const ifd0: Entry[] = []
  const exif: Entry[] = []
  if (meta.description) ifd0.push({ tag: 0x010e, type: ASCII, data: ascii(meta.description) })
  ifd0.push({ tag: 0x0131, type: ASCII, data: ascii('SlideSnap') })
  if (meta.date?.year) {
    const d = ascii(exifDate(meta.date))
    ifd0.push({ tag: 0x0132, type: ASCII, data: d })
    exif.push({ tag: 0x9003, type: ASCII, data: d }, { tag: 0x9004, type: ASCII, data: d })
  }
  if (meta.title) ifd0.push({ tag: 0x9c9b, type: BYTE, data: ucs2(meta.title) })
  if (meta.description) ifd0.push({ tag: 0x9c9c, type: BYTE, data: ucs2(meta.description) })
  if (meta.tags?.length) ifd0.push({ tag: 0x9c9e, type: BYTE, data: ucs2(meta.tags.join('; ')) })
  if (ifd0.length <= 1 && !exif.length) return null
  if (exif.length) ifd0.push({ tag: 0x8769, type: LONG, data: u32(0) }) // patched below

  // TIFF header (little endian), IFD0 right after it, Exif IFD after IFD0.
  const header = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0])
  let exifAt = 0
  const first = ifd(ifd0, 8, (bytes, at) => {
    if (!exif.length) return
    exifAt = 8 + bytes.length
    new DataView(bytes.buffer).setUint32(at(0x8769), exifAt, true)
  })
  const second = exif.length ? ifd(exif, exifAt) : new Uint8Array(0)
  const tiff = new Uint8Array(header.length + first.length + second.length)
  tiff.set(header, 0)
  tiff.set(first, header.length)
  tiff.set(second, header.length + first.length)

  const len = 2 + 6 + tiff.length
  if (len > 0xffff) return null
  const seg = new Uint8Array(2 + len)
  seg.set([0xff, 0xe1, len >> 8, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0], 0) // "Exif\0\0"
  seg.set(tiff, 10)
  return seg
}

/** Insert EXIF into a JPEG (right after SOI). Non-JPEG input is returned unchanged. */
export async function withExif(jpeg: Blob, meta: PhotoMeta): Promise<Blob> {
  const seg = exifSegment(meta)
  if (!seg) return jpeg
  const bytes = new Uint8Array(await jpeg.arrayBuffer())
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return jpeg
  return new Blob([bytes.subarray(0, 2), seg as Uint8Array<ArrayBuffer>, bytes.subarray(2)], { type: 'image/jpeg' })
}
