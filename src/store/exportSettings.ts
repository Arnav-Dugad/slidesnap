import { create } from 'zustand'
import type { ExportSettings } from '../export/actions'
import { DEFAULT_TEMPLATE } from '../export/filename'

const KEY = 'slidesnap:export'
// Photos: JPEG at high quality is visually lossless and a fraction of a PNG's size.
const defaults: ExportSettings = { format: 'jpeg', quality: 0.95, maxWidth: 0, template: DEFAULT_TEMPLATE, clips: 'video', estimatedDates: false }

function load(): ExportSettings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return defaults
  }
}

export const useExportSettings = create<ExportSettings & { update: (p: Partial<ExportSettings>) => void }>((set, get) => ({
  ...load(),
  update: (p) => {
    set(p)
    const { update: _u, ...rest } = get()
    void _u
    localStorage.setItem(KEY, JSON.stringify(rest))
  },
}))
