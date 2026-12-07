import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { lazy, Suspense, useState } from 'react'
import { Background } from './components/layout/Background'
import { Header } from './components/layout/Header'
import { Landing } from './components/landing/Landing'
import { ProcessingView } from './components/processing/ProcessingView'
import { ErrorView } from './components/processing/ErrorView'
import { Toaster } from './components/ui/Toaster'
import { Announcer } from './components/ui/Announcer'
import { useFileIntake } from './hooks/useFileIntake'
import { useShortcuts } from './hooks/useShortcuts'
import { useApp } from './store/app'
import { toast } from './store/ui'
import { useUi } from './store/ui'
import './store/history'
import { loadResults } from './lazy'

// Heavier screens load on demand; ProcessingView prefetches the results chunk.
const ResultsView = lazy(() => loadResults().then((m) => ({ default: m.ResultsView })))
const ExportDialog = lazy(() => import('./components/export/ExportDialog').then((m) => ({ default: m.ExportDialog })))
const HistoryDialog = lazy(() => import('./components/history/HistoryDialog').then((m) => ({ default: m.HistoryDialog })))
const ShortcutsDialog = lazy(() => import('./components/ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog })))
const AiDialog = lazy(() => import('./components/ai/AiDialog').then((m) => ({ default: m.AiDialog })))

export function App() {
  const stage = useApp((s) => s.stage)
  const loadFile = useApp((s) => s.loadFile)
  const reset = useApp((s) => s.reset)
  const { dragging, open } = useFileIntake(
    (f) => void loadFile(f),
    (name) => toast({ kind: 'error', title: 'That isn’t a video', body: `${name} doesn’t look like a video file. Try an MP4, MOV or WebM.` }),
  )
  useShortcuts(open)
  const exportOpen = useUi((s) => s.exportOpen)
  const historyOpen = useUi((s) => s.historyOpen)
  const shortcutsOpen = useUi((s) => s.shortcutsOpen)
  const aiOpen = useUi((s) => s.aiOpen)

  return (
    <LayoutGroup>
      <a href="#main" className="sr-only-focusable fixed left-3 top-3 z-[200] rounded-lg bg-accent px-3 py-2 text-sm text-accent-fg">
        Skip to content
      </a>
      <Background />
      <Header onHome={reset} />
      <main id="main" className="relative z-10">
        <AnimatePresence mode="popLayout">
          {stage === 'landing' && <Landing key="landing" dragging={dragging} onPick={open} />}
          {(stage === 'loading' || stage === 'processing') && <ProcessingView key="processing" />}
          {stage === 'results' && (
            <Suspense key="results" fallback={null}>
              <ResultsView onPick={open} />
            </Suspense>
          )}
          {stage === 'error' && <ErrorView key="error" onPick={open} />}
        </AnimatePresence>
      </main>
      <AnimatePresence>
        {dragging && stage !== 'landing' && (
          <motion.div
            className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-bg/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="rounded-3xl border border-dashed border-accent px-10 py-8 text-lg font-medium shadow-glow">Drop to start a new extraction</div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Mounted on first open, then kept so their exit animations play. */}
      <Suspense fallback={null}>
        <Lazy when={exportOpen}>{() => <ExportDialog />}</Lazy>
        <Lazy when={historyOpen}>{() => <HistoryDialog />}</Lazy>
        <Lazy when={shortcutsOpen}>{() => <ShortcutsDialog />}</Lazy>
        <Lazy when={aiOpen}>{() => <AiDialog />}</Lazy>
      </Suspense>
      <Toaster />
      <Announcer />
    </LayoutGroup>
  )
}

/** Render children only once `when` has been true at least once. */
function Lazy({ when, children }: { when: boolean; children: () => React.ReactNode }) {
  const [seen, setSeen] = useState(when)
  if (when && !seen) setSeen(true)
  return seen || when ? <>{children()}</> : null
}
