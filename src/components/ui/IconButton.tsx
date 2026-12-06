import { forwardRef, type ReactNode } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { cn } from '../../lib/cn'
import { Tooltip } from './Tooltip'

interface Props extends Omit<HTMLMotionProps<'button'>, 'children'> {
  label: string
  shortcut?: string
  children: ReactNode
  active?: boolean
  tooltipSide?: 'top' | 'bottom'
  size?: 'sm' | 'md'
}

export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { label, shortcut, children, className, active, tooltipSide = 'bottom', size = 'md', ...rest },
  ref,
) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={tooltipSide}>
      <motion.button
        ref={ref}
        type="button"
        aria-label={label}
        whileTap={{ scale: 0.88 }}
        transition={{ type: 'spring', stiffness: 600, damping: 28 }}
        className={cn(
          'inline-flex items-center justify-center rounded-xl text-muted transition-colors hover:bg-line hover:text-fg disabled:pointer-events-none disabled:opacity-40 [&>svg]:size-[18px]',
          size === 'md' ? 'size-10' : 'size-8 rounded-lg [&>svg]:size-4',
          active && 'bg-line text-fg',
          className,
        )}
        {...rest}
      >
        {children}
      </motion.button>
    </Tooltip>
  )
})
