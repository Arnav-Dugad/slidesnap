export function median(values: ArrayLike<number>): number {
  const n = values.length
  if (!n) return 0
  const a = Float64Array.from(values as ArrayLike<number>).sort()
  return n % 2 ? a[(n - 1) >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2
}

/** Median absolute deviation (unscaled). */
export function mad(values: ArrayLike<number>, med = median(values)): number {
  const dev = new Float64Array(values.length)
  for (let i = 0; i < values.length; i++) dev[i] = Math.abs(values[i] - med)
  return median(dev)
}

/** 1.4826 × MAD estimates σ for Gaussian noise. */
export const MAD_SIGMA = 1.4826

/** Robust adaptive threshold: max(floor, median + k·σ̂). */
export function adaptiveThreshold(values: ArrayLike<number>, k: number, floor: number): number {
  const med = median(values)
  return Math.max(floor, med + k * MAD_SIGMA * mad(values, med))
}

/**
 * Sensitivity 0..1 → threshold parameters.
 * 0 = only obvious hard cuts, 1 = every small change (e.g. build animations).
 */
export function sensitivityParams(s: number): { k: number; floor: number } {
  const c = Math.max(0, Math.min(1, s))
  return { k: 14 - 11 * c, floor: 0.16 - 0.12 * c }
}

export const PRESETS = {
  hard: { label: 'Hard cuts only', value: 0.15, hint: 'Only big, obvious slide changes' },
  balanced: { label: 'Balanced', value: 0.5, hint: 'Recommended for most videos' },
  everything: { label: 'Catch everything', value: 0.9, hint: 'Also catches small builds and bullet reveals' },
} as const
export type PresetKey = keyof typeof PRESETS

export function presetFor(value: number): PresetKey | null {
  for (const [k, p] of Object.entries(PRESETS)) if (Math.abs(p.value - value) < 0.001) return k as PresetKey
  return null
}
