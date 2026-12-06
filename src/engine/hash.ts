import { SIG_H, SIG_W, resampleGray } from './signature'

/** 64-bit hash stored as two unsigned 32-bit halves. */
export type Hash64 = [number, number]

function bitsToHash(bits: ArrayLike<boolean | number>): Hash64 {
  let hi = 0
  let lo = 0
  for (let i = 0; i < 32; i++) if (bits[i]) hi |= 1 << i
  for (let i = 0; i < 32; i++) if (bits[32 + i]) lo |= 1 << i
  return [hi >>> 0, lo >>> 0]
}

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export function hamming(a: Hash64, b: Hash64): number {
  return popcount32((a[0] ^ b[0]) >>> 0) + popcount32((a[1] ^ b[1]) >>> 0)
}

/**
 * Difference hash: is each cell clearly darker than its right neighbour (9×8 grid)?
 * The small margin keeps flat regions (common on slides) stable under noise.
 */
export function dHash(gray: ArrayLike<number>, w = SIG_W, h = SIG_H): Hash64 {
  const g = resampleGray(gray, w, h, 9, 8)
  const bits: boolean[] = []
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(g[y * 9 + x + 1] - g[y * 9 + x] > 2)
  return bitsToHash(bits)
}

const N = 32
const COS = (() => {
  const t = new Float64Array(N * N)
  for (let k = 0; k < N; k++) for (let n = 0; n < N; n++) t[k * N + n] = Math.cos(((2 * n + 1) * k * Math.PI) / (2 * N))
  return t
})()

/** Perceptual hash: low-frequency 8×8 DCT coefficients of a 32×32 image vs their median. */
export function pHash(gray: ArrayLike<number>, w = SIG_W, h = SIG_H): Hash64 {
  const g = resampleGray(gray, w, h, N, N)
  // Separable DCT-II, only the 8 lowest frequencies are needed in each direction.
  const rows = new Float64Array(N * 8)
  for (let y = 0; y < N; y++)
    for (let u = 0; u < 8; u++) {
      let s = 0
      for (let x = 0; x < N; x++) s += g[y * N + x] * COS[u * N + x]
      rows[y * 8 + u] = s
    }
  const coeffs = new Float64Array(64)
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      let s = 0
      for (let y = 0; y < N; y++) s += rows[y * 8 + u] * COS[v * N + y]
      coeffs[v * 8 + u] = s
    }
  const ac = Array.from(coeffs.subarray(1)).sort((a, b) => a - b)
  const med = ac[31]
  const bits: boolean[] = []
  for (let i = 0; i < 64; i++) bits.push(coeffs[i] > med)
  return bitsToHash(bits)
}

export function hashToHex(h: Hash64): string {
  return h[0].toString(16).padStart(8, '0') + h[1].toString(16).padStart(8, '0')
}
