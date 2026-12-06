import { useId, useState, type ReactElement, type ReactNode, cloneElement } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { cn } from '../../lib/cn'

interface Props {
  label: ReactNode
  shortcut?: string
  side?: 'top' | 'bottom'
  children: ReactElement<Record<string, unknown>>
  className?: string
}

/** Lightweight tooltip shown on hover and keyboard focus, wired up with aria-describedby. */
export function Tooltip({ label, shortcut, side = 'top', children, className }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = () => {
    timer = setTimeout(() => setOpen(true), 350)
  }
  const hide = () => {
    clearTimeout(timer)
    setOpen(false)
  }
  return (
    <span
      className={cn('relative inline-flex', className)}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={() => setOpen(true)}
      onBlur={hide}
      onPointerDown={hide}
    >
      {cloneElement(children, {
        'aria-describedby': [children.props['aria-describedby'] as string | undefined, open ? id : undefined].filter(Boolean).join(' ') || undefined,
      })}
      <AnimatePresence>
        {open && (
          <motion.span
            role="tooltip"
            id={id}
            initial={{ opacity: 0, y: side === 'top' ? 4 : -4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ type: 'spring', stiffness: 600, damping: 35 }}
            className={cn(
              'pointer-events-none absolute left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-lg border border-line bg-panel-solid px-2.5 py-1.5 text-xs text-fg shadow-card',
              side === 'top' ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]',
            )}
          >
            {label}
            {shortcut && <kbd className="rounded border border-line px-1 font-mono text-[10px] text-subtle">{shortcut}</kbd>}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
