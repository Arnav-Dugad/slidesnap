import { cn } from '../../lib/cn'

interface Props {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  label: string
  valueText?: string
  className?: string
}

export function Slider({ value, min, max, step = 1, onChange, label, valueText, className }: Props) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <input
      type="range"
      className={cn('range w-full', className)}
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      aria-valuetext={valueText}
      style={{ ['--pct' as string]: `${pct}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}
