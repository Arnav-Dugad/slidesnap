/**
 * Letterbox / pillarbox detection on a full-resolution luma image.
 * Returns the content rectangle (or the full frame if no bars are found).
 */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const DARK_MEAN = 20
const DARK_MAX = 48

function rowIsBar(luma: ArrayLike<number>, w: number, y: number): boolean {
  const step = Math.max(1, Math.floor(w / 256))
  let sum = 0
  let n = 0
  let max = 0
  for (let x = 0; x < w; x += step) {
    const v = luma[y * w + x]
    sum += v
    n++
    if (v > max) max = v
  }
  return sum / n < DARK_MEAN && max < DARK_MAX
}

function colIsBar(luma: ArrayLike<number>, w: number, h: number, x: number, y0: number, y1: number): boolean {
  const step = Math.max(1, Math.floor((y1 - y0) / 256))
  let sum = 0
  let n = 0
  let max = 0
  for (let y = y0; y < y1; y += step) {
    const v = luma[y * w + x]
    sum += v
    n++
    if (v > max) max = v
  }
  return n > 0 && sum / n < DARK_MEAN && max < DARK_MAX && h > 0
}

export function detectBars(luma: ArrayLike<number>, w: number, h: number): Rect {
  let top = 0
  while (top < h / 2 && rowIsBar(luma, w, top)) top++
  let bottom = h - 1
  while (bottom > h / 2 && rowIsBar(luma, w, bottom)) bottom--
  let left = 0
  while (left < w / 2 && colIsBar(luma, w, h, left, top, bottom + 1)) left++
  let right = w - 1
  while (right > w / 2 && colIsBar(luma, w, h, right, top, bottom + 1)) right--

  // Ignore slivers (< 1.5% of the dimension) and frames that are mostly black.
  const minV = Math.max(2, Math.round(h * 0.015))
  const minH = Math.max(2, Math.round(w * 0.015))
  if (top < minV) top = 0
  if (h - 1 - bottom < minV) bottom = h - 1
  if (left < minH) left = 0
  if (w - 1 - right < minH) right = w - 1
  const rect = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
  if (rect.w < w * 0.4 || rect.h < h * 0.4) return { x: 0, y: 0, w, h }
  return rect
}
