import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../store/app'

const COLORS = ['var(--accent)', '#8b9cff', '#ff9a6b', '#5fe3c0', '#f6d06b', 'var(--fg)']

/** A short confetti burst when an extraction finishes. */
export function Celebration() {
  const finishedAt = useApp((s) => s.finishedAt)
  const reduce = useReducedMotion()
  const [show, setShow] = useState(0)
  useEffect(() => {
    if (!finishedAt || reduce || Date.now() - finishedAt > 3000) return
    setShow(finishedAt)
    const t = setTimeout(() => setShow(0), 1800)
    return () => clearTimeout(t)
  }, [finishedAt, reduce])
  const parts = useMemo(
    () =>
      Array.from({ length: 56 }, (_, i) => {
        const a = (i / 56) * Math.PI * 2 + Math.random() * 0.4
        const v = 180 + Math.random() * 320
        return { dx: Math.cos(a) * v, dy: Math.sin(a) * v - 120, r: Math.random() * 540 - 270, c: COLORS[i % COLORS.length], w: 5 + Math.random() * 6, round: i % 3 === 0 }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [show],
  )
  return (
    <AnimatePresence>
      {show > 0 && (
        <motion.div key={show} className="pointer-events-none fixed left-1/2 top-[38%] z-[150]" aria-hidden exit={{ opacity: 0 }}>
          {parts.map((p, i) => (
            <motion.span
              key={i}
              className="absolute block"
              style={{ width: p.w, height: p.round ? p.w : p.w * 0.45, background: p.c, borderRadius: p.round ? 999 : 2 }}
              initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.4 }}
              animate={{ x: p.dx, y: [0, p.dy, p.dy + 260], opacity: [1, 1, 0], rotate: p.r, scale: 1 }}
              transition={{ duration: 1.6, ease: [0.15, 0.7, 0.4, 1] }}
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
