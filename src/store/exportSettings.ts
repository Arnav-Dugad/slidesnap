import { create } from 'zustand'
import type { ExportSettings } from '../export/actions'
import { DEFAULT_TEMPLATE } from '../export/filename'

const KEY = 'slidesnap:export'
const defaults: ExportSettings = { format: 'png', quality: 0.92, maxWidth: 0, template: DEFAULT_TEMPLATE, clips: 'video' }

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
