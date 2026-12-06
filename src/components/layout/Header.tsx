import { AnimatePresence, motion } from 'framer-motion'
import { History, Keyboard, Lock, Moon, Sun } from 'lucide-react'
import { useUi } from '../../store/ui'
import { IconButton } from '../ui/IconButton'
import { Logo } from './Logo'

export function Header({ onHome }: { onHome: () => void }) {
  const theme = useUi((s) => s.theme)
  const toggleTheme = useUi((s) => s.toggleTheme)
  const setShortcuts = useUi((s) => s.setShortcutsOpen)
  const setHistory = useUi((s) => s.setHistoryOpen)
  return (
    <header className="sticky top-0 z-40 border-b border-transparent pt-[env(safe-area-inset-top)] backdrop-blur-md [background:linear-gradient(to_bottom,var(--bg),transparent)]">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <button onClick={onHome} className="rounded-lg" aria-label="SlideSnap home">
          <Logo />
        </button>
        <div className="hidden items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted backdrop-blur md:inline-flex">
          <Lock className="size-3.5 text-accent-ink" aria-hidden />
          Your video never leaves your device
        </div>
        <nav className="flex items-center gap-0.5" aria-label="App">
          <IconButton label="Recent sessions" shortcut="H" onClick={() => setHistory(true)}>
            <History />
          </IconButton>
          {/* Shortcuts are for keyboards: hidden on phones. */}
          <span className="hidden sm:contents">
            <IconButton label="Keyboard shortcuts" shortcut="?" onClick={() => setShortcuts(true)}>
              <Keyboard />
            </IconButton>
          </span>
          <IconButton label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} shortcut="T" onClick={toggleTheme}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={theme}
                initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
                transition={{ duration: 0.18 }}
                className="flex"
              >
                {theme === 'dark' ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}
              </motion.span>
            </AnimatePresence>
          </IconButton>
          <a
            href="https://github.com/Arnav-Dugad/slidesnap"
            target="_blank"
            rel="noreferrer"
            aria-label="Source code on GitHub"
            className="hidden size-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-line hover:text-fg sm:inline-flex"
          >
            <svg viewBox="0 0 24 24" className="size-[18px] fill-current" aria-hidden><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg>
          </a>
        </nav>
      </div>
    </header>
  )
}
