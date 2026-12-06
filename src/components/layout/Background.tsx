import { motion, useReducedMotion } from 'framer-motion'

/** Slow-drifting gradient mesh + grain. Purely decorative. */
export function Background() {
  const reduce = useReducedMotion()
  const drift = (x: number[], y: number[], d: number) =>
    reduce ? {} : { animate: { x, y }, transition: { duration: d, repeat: Infinity, repeatType: 'mirror' as const, ease: 'easeInOut' as const } }
  return (
    <div aria-hidden className="grain pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <motion.div
        className="absolute -left-[15%] -top-[25%] h-[70vmax] w-[70vmax] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(closest-side, var(--mesh-1), transparent)' }}
        {...drift([0, 80, -20], [0, 40, 90], 26)}
      />
      <motion.div
        className="absolute -right-[20%] top-[5%] h-[60vmax] w-[60vmax] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(closest-side, var(--mesh-2), transparent)' }}
        {...drift([0, -60, 30], [0, 70, -30], 32)}
      />
      <motion.div
        className="absolute -bottom-[30%] left-[25%] h-[55vmax] w-[55vmax] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(closest-side, var(--mesh-3), transparent)' }}
        {...drift([0, 50, -40], [0, -50, 20], 38)}
      />
      <div
        className="absolute inset-0 opacity-[0.35] dark:opacity-[0.5]"
        style={{
          backgroundImage: 'linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage: 'radial-gradient(ellipse 70% 55% at 50% 0%, black, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 55% at 50% 0%, black, transparent 75%)',
        }}
      />
    </div>
  )
}
