import { useEffect } from 'react'
import { PRESETS, type PresetKey } from '../engine/stats'
import { selectSlides, useApp } from '../store/app'
import { toast, useUi } from '../store/ui'

export interface ShortcutGroup {
  title: string
  items: Array<{ keys: string[]; label: string }>
}

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: 'General',
    items: [
      { keys: ['O'], label: 'Open a video' },
      { keys: [mod, 'V'], label: 'Paste a video file' },
      { keys: ['H'], label: 'Recent sessions' },
      { keys: ['T'], label: 'Toggle light / dark' },
      { keys: ['?'], label: 'Show this list' },
      { keys: ['P'], label: 'Pause / resume processing' },
    ],
  },
  {
    title: 'Results',
    items: [
      { keys: ['E'], label: 'Export' },
      { keys: ['A'], label: 'Describe with AI' },
      { keys: ['/'], label: 'Search descriptions' },
      { keys: ['1'], label: PRESETS.hard.label },
      { keys: ['2'], label: PRESETS.balanced.label },
      { keys: ['3'], label: PRESETS.everything.label },
      { keys: ['D'], label: 'Show / hide duplicates' },
      { keys: [mod, 'A'], label: 'Select all' },
      { keys: ['Del'], label: 'Remove selected' },
      { keys: ['Esc'], label: 'Clear selection' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: ['Space'], label: 'Play / pause' },
      { keys: [',', '.'], label: 'Step back / forward' },
      { keys: ['M'], label: 'Capture the frame at the playhead' },
      { keys: ['←', '→'], label: 'Move focused cut' },
      { keys: ['Del'], label: 'Delete focused cut' },
    ],
  },
  {
    title: 'Viewer',
    items: [
      { keys: ['←', '→'], label: 'Previous / next picture' },
      { keys: ['+', '−'], label: 'Zoom in / out' },
      { keys: ['0'], label: 'Reset zoom' },
      { keys: ['Esc'], label: 'Close' },
    ],
  },
]

const PRESET_KEYS: Record<string, PresetKey> = { '1': 'hard', '2': 'balanced', '3': 'everything' }

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['range', 'checkbox', 'radio', 'button'].includes(type)
  }
  return false
}

/** App-wide single-key shortcuts. Component-level keys (timeline, viewer, dialogs) handle themselves first. */
export function useShortcuts(openPicker: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isTyping(e.target)) return
      const ui = useUi.getState()
      // A modal or the viewer owns the keyboard while open (store state, so a
      // dialog still animating out doesn't swallow the next key).
      if (ui.exportOpen || ui.historyOpen || ui.shortcutsOpen || ui.aiOpen || ui.lightbox) return
      const app = useApp.getState()
      const results = app.stage === 'results'
      const k = e.key
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey

      if ((e.ctrlKey || e.metaKey) && !e.altKey && k.toLowerCase() === 'a' && results) {
        e.preventDefault()
        const { visible } = selectSlides(app)
        app.setSelection(visible.map((s) => s.id))
        ui.announce(`${visible.length} selected`)
        return
      }
      if (!plain) return

      if (k === '?') {
        e.preventDefault()
        ui.setShortcutsOpen(true)
      } else if (k === 'o' || k === 'O') {
        if (app.stage === 'processing' || app.stage === 'loading') return
        openPicker()
      } else if (k === 't' || k === 'T') {
        ui.toggleTheme()
      } else if (k === 'h' || k === 'H') {
        ui.setHistoryOpen(true)
      } else if ((k === 'p' || k === 'P') && app.stage === 'processing') {
        if (app.paused) app.resume()
        else app.pause()
      } else if (!results) {
        return
      } else if (k === 'e' || k === 'E') {
        ui.setExportOpen(true)
      } else if (k === 'a' || k === 'A') {
        ui.setAiOpen(true)
      } else if (k === '/') {
        const search = document.querySelector<HTMLInputElement>('input[aria-label="Search photos by AI description"]')
        if (search) {
          e.preventDefault()
          search.focus()
        }
      } else if (k === 'd' || k === 'D') {
        app.setShowDuplicates(!app.showDuplicates)
        ui.announce(app.showDuplicates ? 'Duplicates hidden' : 'Duplicates shown')
      } else if (PRESET_KEYS[k]) {
        const p = PRESETS[PRESET_KEYS[k]]
        if (app.fromHistory) return
        void app.setSensitivity(p.value)
        ui.announce(`${p.label} preset`)
      } else if ((k === 'Delete' || k === 'Backspace') && app.selection.length) {
        e.preventDefault()
        const ids = app.selection
        app.removeSlides(ids)
        toast({
          kind: 'info',
          title: `Removed ${ids.length} picture${ids.length === 1 ? '' : 's'}`,
          action: { label: 'Undo', run: () => useApp.getState().restoreSlides(ids) },
        })
      } else if (k === 'Escape' && app.selection.length) {
        app.setSelection([])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openPicker])
}
