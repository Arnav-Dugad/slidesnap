import { motion } from 'framer-motion'
import type { ReactNode } from 'react'

interface Props {
  value: number // 0..1
  size?: number
  stroke?: number
  children?: ReactNode
  indeterminate?: boolean
}

export function ProgressRing({ value, size = 168, stroke = 6, children, indeterminate }: Props) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(1, value))
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          animate={indeterminate ? { strokeDashoffset: [c * 0.95, c * 0.25, c * 0.95], rotate: [0, 360] } : { strokeDashoffset: c * (1 - v) }}
          transition={indeterminate ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : { type: 'spring', stiffness: 60, damping: 20 }}
          style={{ filter: 'drop-shadow(0 0 6px var(--accent-glow))', transformOrigin: 'center' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}
