import { motion } from 'framer-motion'
import { cn } from '../../lib/cn'

interface Props {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  description?: string
  className?: string
}

export function Switch({ checked, onChange, label, description, className }: Props) {
  return (
    <label className={cn('flex cursor-pointer items-center justify-between gap-4', className)}>
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        {description && <span className="block text-xs text-subtle">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-6 w-10 shrink-0 rounded-full border transition-colors',
          checked ? 'border-transparent bg-accent' : 'border-line-strong bg-line',
        )}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 700, damping: 35 }}
          className={cn(
            'absolute top-0.5 size-[18px] rounded-full shadow',
            checked ? 'right-0.5 bg-accent-fg' : 'left-0.5 bg-fg/80',
          )}
        />
      </button>
    </label>
  )
}
