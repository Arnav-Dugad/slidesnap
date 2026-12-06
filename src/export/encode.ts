export type ImageFormat = 'png' | 'jpeg' | 'webp'

export const MIME: Record<ImageFormat, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
export const EXT: Record<ImageFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' }

export interface EncodeOptions {
  format: ImageFormat
  /** 0..1 for JPEG/WebP. */
  quality: number
  /** 0 = original size. */
  maxWidth: number
}

let webpOk: boolean | null = null
export async function canEncodeWebp(): Promise<boolean> {
  if (webpOk !== null) return webpOk
  const c = new OffscreenCanvas(2, 2)
  c.getContext('2d')
  const b = await c.convertToBlob({ type: 'image/webp' })
  webpOk = b.type === 'image/webp'
  return webpOk
}

/** Re-encode a lossless master PNG into the requested format/size. */
export async function encodeImage(master: Blob, o: EncodeOptions): Promise<Blob> {
  if (o.format === 'png' && !o.maxWidth) return master
  const bmp = await createImageBitmap(master)
  try {
    const scale = o.maxWidth && bmp.width > o.maxWidth ? o.maxWidth / bmp.width : 1
    if (o.format === 'png' && scale === 1) return master
    const w = Math.round(bmp.width * scale)
    const h = Math.round(bmp.height * scale)
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { alpha: o.format === 'png' })!
    ctx.imageSmoothingQuality = 'high'
    if (o.format === 'jpeg') {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
    }
    ctx.drawImage(bmp, 0, 0, w, h)
    return await c.convertToBlob({ type: MIME[o.format], quality: o.format === 'png' ? undefined : o.quality })
  } finally {
    bmp.close()
  }
}
