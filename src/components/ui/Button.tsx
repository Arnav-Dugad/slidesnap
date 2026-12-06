import { forwardRef, type ReactNode } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { cn } from '../../lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  iconRight?: ReactNode
  children?: ReactNode
}

const variants: Record<Variant, string> = {
  primary:
    'bg-accent text-accent-fg font-medium shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_8px_24px_-8px_var(--accent-glow)] hover:brightness-105',
  secondary: 'bg-panel-solid text-fg border border-line hover:border-line-strong hover:bg-bg-elev',
  ghost: 'text-muted hover:text-fg hover:bg-line',
  danger: 'text-danger border border-line hover:border-danger/50 hover:bg-danger/10',
}
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-[15px] gap-2.5 rounded-2xl',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, className, children, disabled, ...rest },
  ref,
) {
  return (
    <motion.button
      ref={ref}
      type="button"
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
      disabled={disabled}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap transition-[background,border-color,color,filter] duration-150 disabled:pointer-events-none disabled:opacity-40',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {icon && <span className="-ml-0.5 flex shrink-0 [&>svg]:size-4">{icon}</span>}
      {children}
      {iconRight && <span className="-mr-0.5 flex shrink-0 [&>svg]:size-4">{iconRight}</span>}
    </motion.button>
  )
})
