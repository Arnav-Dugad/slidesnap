import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { Background } from './components/layout/Background'
import { Header } from './components/layout/Header'
import { Landing } from './components/landing/Landing'
import { ProcessingView } from './components/processing/ProcessingView'
import { ErrorView } from './components/processing/ErrorView'
import { ResultsView } from './components/results/ResultsView'
import { Toaster } from './components/ui/Toaster'
import { Announcer } from './components/ui/Announcer'
import { useFileIntake } from './hooks/useFileIntake'
import { useShortcuts } from './hooks/useShortcuts'
import { ExportDialog } from './components/export/ExportDialog'
import { HistoryDialog } from './components/history/HistoryDialog'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { useApp } from './store/app'
import { toast } from './store/ui'
import './store/history'

export function App() {
  const stage = useApp((s) => s.stage)
  const loadFile = useApp((s) => s.loadFile)
  const reset = useApp((s) => s.reset)
  const { dragging, open } = useFileIntake(
    (f) => void loadFile(f),
    (name) => toast({ kind: 'error', title: 'That isn’t a video', body: `${name} doesn’t look like a video file. Try an MP4, MOV or WebM.` }),
  )
  useShortcuts(open)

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
          {stage === 'results' && <ResultsView key="results" onPick={open} />}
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
      <ExportDialog />
      <HistoryDialog />
      <ShortcutsDialog />
      <Toaster />
      <Announcer />
    </LayoutGroup>
  )
}
