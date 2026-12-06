/**
 * Minimal PDF writer: one JPEG per page (DCTDecode), page sized to the image's
 * aspect ratio at A4-landscape width. No dependencies.
 */
export interface PdfPage {
  jpeg: Uint8Array
  width: number
  height: number
}

const enc = new TextEncoder()

export function makePdf(pages: PdfPage[], title = 'Slides'): Blob {
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (data: string | Uint8Array) => {
    const b = typeof data === 'string' ? enc.encode(data) : data
    chunks.push(b)
    length += b.length
  }
  const obj = (n: number, body: string | Uint8Array[], dict?: string) => {
    offsets[n] = length
    push(`${n} 0 obj\n`)
    if (typeof body === 'string') push(body)
    else {
      push(dict!)
      push('\nstream\n')
      body.forEach(push)
      push('\nendstream')
    }
    push('\nendobj\n')
  }

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  const n = pages.length
  // 1 catalog, 2 pages, 3 info; then per page: page, image, content.
  const pageId = (i: number) => 4 + i * 3
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`)
  const safeTitle = title.replace(/[()\\]/g, '')
  obj(3, `<< /Title (${safeTitle}) /Producer (SlideSnap) >>`)
  pages.forEach((p, i) => {
    const W = 842
    const H = Math.round((W * p.height) / p.width)
    const id = pageId(i)
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`)
    obj(id + 1, [p.jpeg], `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`)
    const content = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`)
    obj(id + 2, [content], `<< /Length ${content.length} >>`)
  })
  const xref = length
  const total = 4 + n * 3
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`
  for (let i = 1; i < total; i++) table += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  push(table)
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
}
