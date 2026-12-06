import { motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion'
import { Film, Lock, Upload } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { Kbd } from '../ui/Kbd'

interface Props {
  dragging: boolean
  onPick: () => void
}

/** Big inviting drop target. Glows, scales and gets pulled toward the cursor while a file is dragged. */
export function DropZone({ dragging, onPick }: Props) {
  const ref = useRef<HTMLButtonElement>(null)
  const reduce = useReducedMotion()
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const x = useSpring(mx, { stiffness: 220, damping: 18 })
  const y = useSpring(my, { stiffness: 220, damping: 18 })

  useEffect(() => {
    if (reduce) return
    const pull = (cx: number, cy: number, strength: number) => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const dx = cx - (r.left + r.width / 2)
      const dy = cy - (r.top + r.height / 2)
      const dist = Math.hypot(dx, dy)
      const reach = Math.max(r.width, r.height) * 1.1
      const f = Math.max(0, 1 - dist / reach) * strength
      mx.set((dx / (dist || 1)) * f)
      my.set((dy / (dist || 1)) * f)
    }
    const onDrag = (e: DragEvent) => pull(e.clientX, e.clientY, 22)
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') pull(e.clientX, e.clientY, 6)
    }
    window.addEventListener('dragover', onDrag)
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('dragover', onDrag)
      window.removeEventListener('pointermove', onMove)
    }
  }, [mx, my, reduce])

  useEffect(() => {
    if (!dragging) {
      mx.set(0)
      my.set(0)
    }
  }, [dragging, mx, my])

  return (
    <motion.button
      ref={ref}
      type="button"
      layoutId="stage"
      onClick={onPick}
      aria-label="Choose a slideshow video to extract slides from"
      style={{ x, y }}
      animate={{ scale: dragging ? 1.035 : 1 }}
      whileHover={{ scale: dragging ? 1.035 : 1.01 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={cn(
        'group relative w-full overflow-hidden rounded-[28px] border bg-panel p-8 text-left backdrop-blur-xl transition-[border-color,box-shadow] duration-300 sm:p-10',
        dragging ? 'border-accent shadow-glow' : 'border-line hover:border-line-strong',
      )}
    >
      {/* dashed inner frame */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-3 rounded-[20px] border border-dashed transition-colors',
          dragging ? 'border-accent/70' : 'border-line-strong',
        )}
      />
      {/* sweeping glow */}
      <motion.span
        aria-hidden
        className="pointer-events-none absolute -inset-x-1/2 -top-1/2 h-[200%] opacity-0 group-hover:opacity-100"
        style={{ background: 'conic-gradient(from 180deg at 50% 50%, transparent 0 75%, var(--accent-glow) 85%, transparent 95%)' }}
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
      />
      <span aria-hidden className="pointer-events-none absolute inset-[1px] rounded-[27px] bg-panel-solid/80" />

      <span className="relative flex flex-col items-center gap-5 text-center">
        <motion.span
          className={cn(
            'flex size-16 items-center justify-center rounded-2xl border transition-colors',
            dragging ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-bg-elev text-fg',
          )}
          animate={dragging && !reduce ? { y: [0, -6, 0] } : { y: 0 }}
          transition={{ duration: 0.9, repeat: dragging ? Infinity : 0 }}
        >
          {dragging ? <Upload className="size-7" /> : <Film className="size-7" />}
        </motion.span>
        <span>
          <span className="block text-xl font-semibold tracking-tight sm:text-2xl">
            {dragging ? 'Release to extract' : 'Drop a slideshow video'}
          </span>
          <span className="mt-1.5 block text-sm text-muted">
            or <span className="font-medium text-accent-ink underline decoration-accent/40 underline-offset-4">browse files</span>
            <span className="hidden sm:inline">
              {' '}· paste with <Kbd>Ctrl</Kbd> <Kbd>V</Kbd>
            </span>
          </span>
        </span>
        <span className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-subtle">
          {['MP4', 'MOV', 'WebM', 'M4V'].map((f) => (
            <span key={f} className="rounded-md border border-line px-1.5 py-0.5">
              {f}
            </span>
          ))}
          <span className="px-1">up to several GB</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <Lock className="size-3.5 text-accent-ink" /> Your video never leaves your device
        </span>
      </span>
    </motion.button>
  )
}
