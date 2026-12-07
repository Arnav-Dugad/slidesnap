import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { useUi } from '../../store/ui'
import { cn } from '../../lib/cn'

const icons = {
  info: <Info className="size-4 text-muted" />,
  success: <CheckCircle2 className="size-4 text-accent-ink" />,
  error: <TriangleAlert className="size-4 text-danger" />,
}

export function Toaster() {
  const toasts = useUi((s) => s.toasts)
  const dismiss = useUi((s) => s.dismissToast)
  // On phones, dialogs are bottom sheets with their buttons at the bottom:
  // while one is open, toasts show at the top so they don't cover them.
  const dialogOpen = useUi((s) => s.exportOpen || s.aiOpen || s.historyOpen || s.shortcutsOpen)
  // The viewer has its buttons along the bottom on every screen size.
  const viewerOpen = useUi((s) => !!s.lightbox)
  const placement = viewerOpen
    ? 'top-14 sm:items-end'
    : dialogOpen
      ? 'top-0 pt-[max(1rem,env(safe-area-inset-top))] sm:bottom-0 sm:top-auto sm:items-end sm:pb-[max(1rem,env(safe-area-inset-bottom))]'
      : 'bottom-0 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end'
  return (
    <div aria-live="polite" className={cn('pointer-events-none fixed inset-x-0 z-[130] flex flex-col items-center gap-2 p-4', placement)}>
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            role={t.kind === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="glass pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl px-4 py-3"
          >
            <span className="mt-0.5">{icons[t.kind]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.title}</p>
              {t.body && <p className={cn('mt-0.5 text-[13px] text-muted')}>{t.body}</p>}
              {t.action && (
                <button
                  className="mt-1.5 text-[13px] font-medium text-accent-ink hover:underline"
                  onClick={() => {
                    t.action!.run()
                    dismiss(t.id)
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="rounded-md p-0.5 text-subtle hover:text-fg">
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
