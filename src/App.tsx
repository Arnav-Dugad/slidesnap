import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { useState } from 'react'
import { Background } from './components/layout/Background'
import { Header } from './components/layout/Header'
import { Landing } from './components/landing/Landing'
import { Toaster } from './components/ui/Toaster'
import { Announcer } from './components/ui/Announcer'
import { Button } from './components/ui/Button'
import { useFileIntake } from './hooks/useFileIntake'
import { toast } from './store/ui'
import { formatBytes } from './lib/format'

export function App() {
  const [file, setFile] = useState<File | null>(null)
  const { dragging, open } = useFileIntake(
    (f) => setFile(f),
    (name) => toast({ kind: 'error', title: 'That isn’t a video', body: `${name} doesn’t look like a video file. Try an MP4, MOV or WebM.` }),
  )

  return (
    <LayoutGroup>
      <a href="#main" className="sr-only-focusable fixed left-3 top-3 z-[200] rounded-lg bg-accent px-3 py-2 text-sm text-accent-fg">
        Skip to content
      </a>
      <Background />
      <Header onHome={() => setFile(null)} />
      <main id="main" className="relative z-10">
        <AnimatePresence mode="popLayout">
          {!file ? (
            <Landing key="landing" dragging={dragging} onPick={open} />
          ) : (
            <motion.section key="file" className="mx-auto max-w-3xl px-4 py-10">
              <motion.div layoutId="stage" className="glass rounded-[28px] p-8">
                <p className="font-mono text-xs text-subtle">Selected</p>
                <p className="mt-1 text-lg font-medium">{file.name}</p>
                <p className="text-sm text-muted">{formatBytes(file.size)}</p>
                <Button className="mt-6" onClick={() => setFile(null)}>
                  Choose another
                </Button>
              </motion.div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
      <AnimatePresence>
        {dragging && file && (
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
      <Toaster />
      <Announcer />
    </LayoutGroup>
  )
}
