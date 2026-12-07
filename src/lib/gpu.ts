/**
 * Which GPU the browser draws with. On laptops with two GPUs, Chrome often
 * runs on the integrated Intel graphics: video encoding and GPU round trips
 * were measured 20× slower there than on the discrete card (RTX 4060).
 */
let cached: string | null | undefined

export function gpuRenderer(): string | null {
  if (cached !== undefined) return cached
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    cached = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null
  } catch {
    cached = null
  }
  return cached
}

/** Integrated Intel graphics (not an Arc discrete card). */
export function onIntegratedIntel(): boolean {
  const r = gpuRenderer() ?? ''
  return /Intel/i.test(r) && !/Arc/i.test(r)
}

export const isWindows = () => /Windows/i.test(navigator.userAgent)
