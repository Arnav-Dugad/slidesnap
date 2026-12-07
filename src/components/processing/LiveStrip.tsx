import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import { formatTime } from '../../lib/format'

export function LiveStrip({ items }: { items: Array<{ id: number | string; t: number; url: string }> }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
  }, [items.length])
  return (
    <div className="relative">
      <div ref={ref} className="flex h-[92px] gap-2.5 overflow-x-auto pb-2" role="list" aria-label="Pictures found so far">
        {/* popLayout: outgoing previews leave the flow at once, so replacements don't stack on them. */}
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((it, i) => (
            <motion.figure
              key={it.id}
              role="listitem"
              layout
              initial={{ opacity: 0, scale: 0.6, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 380, damping: 22 }}
              className="relative aspect-video h-full shrink-0 overflow-hidden rounded-xl border border-line bg-bg-elev"
            >
              <img src={it.url} alt={`Picture found at ${formatTime(it.t)}`} className="size-full object-cover" />
              <figcaption className="absolute bottom-1 left-1 rounded-md bg-black/60 px-1.5 font-mono text-[10px] text-white">
                {i + 1} · {formatTime(it.t)}
              </figcaption>
            </motion.figure>
          ))}
        </AnimatePresence>
        {!items.length &&
          Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton aspect-video h-full shrink-0 rounded-xl" style={{ opacity: 1 - i * 0.2 }} />)}
      </div>
    </div>
  )
}
