import { create } from 'zustand'

export type Theme = 'dark' | 'light'
export type ToastKind = 'info' | 'success' | 'error'
export interface Toast {
  id: number
  kind: ToastKind
  title: string
  body?: string
  action?: { label: string; run: () => void }
}

const THEME_KEY = 'slidesnap:theme'
let toastSeq = 0

interface UiState {
  theme: Theme
  toggleTheme: () => void
  toasts: Toast[]
  toast: (t: Omit<Toast, 'id'>, ttlMs?: number) => number
  dismissToast: (id: number) => void
  shortcutsOpen: boolean
  setShortcutsOpen: (v: boolean) => void
  historyOpen: boolean
  setHistoryOpen: (v: boolean) => void
  /** Request the timeline to seek (nonce makes repeated jumps re-trigger). */
  jump: { t: number; nonce: number } | null
  jumpTo: (t: number) => void
  lightbox: string | null
  setLightbox: (id: string | null) => void
  exportOpen: boolean
  setExportOpen: (v: boolean) => void
  aiOpen: boolean
  setAiOpen: (v: boolean) => void
  /** Polite screen-reader announcement. */
  announcement: string
  announce: (msg: string) => void
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute('content', theme === 'dark' ? '#09090b' : '#fafaf9'))
}

export const useUi = create<UiState>((set, get) => ({
  theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  toggleTheme: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem(THEME_KEY, next)
    applyTheme(next)
    set({ theme: next })
  },
  toasts: [],
  toast: (t, ttlMs = 4200) => {
    const id = ++toastSeq
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }))
    if (ttlMs > 0) setTimeout(() => get().dismissToast(id), ttlMs)
    return id
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  shortcutsOpen: false,
  setShortcutsOpen: (v) => set({ shortcutsOpen: v }),
  historyOpen: false,
  setHistoryOpen: (v) => set({ historyOpen: v }),
  jump: null,
  jumpTo: (t) => set({ jump: { t, nonce: Date.now() } }),
  lightbox: null,
  setLightbox: (id) => set({ lightbox: id }),
  exportOpen: false,
  setExportOpen: (v) => set({ exportOpen: v }),
  aiOpen: false,
  setAiOpen: (v) => set({ aiOpen: v }),
  announcement: '',
  announce: (msg) => set({ announcement: msg }),
}))

// Follow the OS theme until the user picks one explicitly.
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
  if (localStorage.getItem(THEME_KEY)) return
  const theme: Theme = e.matches ? 'light' : 'dark'
  applyTheme(theme)
  useUi.setState({ theme })
})

export const toast = (t: Omit<Toast, 'id'>, ttlMs?: number) => useUi.getState().toast(t, ttlMs)
