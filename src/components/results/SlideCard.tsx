import { motion } from 'framer-motion'
import { AlertCircle, CalendarCheck, CalendarClock, Check, Clipboard, Copy, Download, Expand, Film, GripVertical, Hand, Loader2, Move3d, Trash2 } from 'lucide-react'
import { insightDate } from '../../ai/insight'
import { useAi } from '../../store/ai'
import { forwardRef, memo, type CSSProperties, type HTMLAttributes } from 'react'
import type { Slide } from '../../store/app'
import { formatDuration, formatTime } from '../../lib/format'
import { cn } from '../../lib/cn'
import { Tooltip } from '../ui/Tooltip'

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect' | 'onCopy' | 'onToggle'> {
  slide: Slide
  index: number
  selected: boolean
  selecting: boolean
  dragging?: boolean
  style?: CSSProperties
  onOpen: () => void
  onToggle: (e: React.MouseEvent | React.KeyboardEvent) => void
  onDownload: () => void
  onCopy: () => void
  onDelete: () => void
  /** Props for the keyboard reorder handle (dnd-kit activator). */
  handleProps?: HTMLAttributes<HTMLButtonElement> & { ref?: (el: HTMLElement | null) => void }
}

export const SlideCard = memo(
  forwardRef<HTMLDivElement, Props>(function SlideCard(
    { slide, index, selected, selecting, dragging, style, onOpen, onToggle, onDownload, onCopy, onDelete, handleProps, ...rest },
    ref,
  ) {
    const img = slide.image
    const insight = useAi((s) => s.insights[slide.id])
    const aiStatus = useAi((s) => s.status[slide.id])
    const aiError = useAi((s) => s.errors[slide.id])
    const date = insightDate(insight)
    const aspect = img ? `${img.width} / ${img.height}` : '16 / 9'
    const low = slide.confidence < 0.6 && !slide.manual
    return (
      <div ref={ref} style={style} {...rest} className={cn('relative', dragging && 'z-30')}>
        <motion.article
          layout="position"
          initial={{ opacity: 0, scale: 0.85, y: 14 }}
          animate={{ opacity: 1, scale: dragging ? 1.04 : 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 26, delay: Math.min(index, 18) * 0.035 }}
          className={cn(
            'group relative overflow-hidden rounded-2xl border bg-panel-solid transition-[border-color,box-shadow]',
            selected ? 'border-accent shadow-glow' : 'border-line hover:border-line-strong',
            dragging && 'shadow-2xl',
            slide.duplicateOf && 'opacity-70',
          )}
          aria-label={`${slide.video ? 'Video clip' : 'Slide'} ${slide.number ?? ''}${slide.duplicateOf ? `, duplicate of slide ${slide.duplicateOfNumber}` : ''}, ${formatTime(slide.start)} to ${formatTime(slide.end)}`}
        >
          <button
            type="button"
            className="relative block w-full cursor-zoom-in overflow-hidden bg-bg-elev text-left"
            style={{ aspectRatio: aspect }}
            onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey || selecting ? onToggle(e) : onOpen())}
            onKeyDown={(e) => {
              if (e.key === ' ') {
                e.preventDefault()
                onToggle(e)
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault()
                onDelete()
              }
            }}
            aria-label={`Open slide ${slide.number ?? ''} (Space to select)`}
            aria-pressed={selected}
          >
            {img ? (
              <img
                src={img.thumbUrl}
                loading="lazy"
                decoding="async"
                alt=""
                draggable={false}
                className="size-full object-contain transition-transform duration-500 group-hover:scale-[1.025]"
              />
            ) : (
              <div className="skeleton absolute inset-0" />
            )}
            <span className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/25 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
            <Expand className="absolute bottom-2.5 right-2.5 size-4 text-white opacity-0 transition-opacity group-hover:opacity-90" aria-hidden />
            {/* Badges sit bottom-left: slide titles usually live top-left. */}
            <span className="pointer-events-none absolute bottom-2 left-2 right-9 flex flex-wrap-reverse gap-1">
              {slide.number !== null && (
                <span className="rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white backdrop-blur">#{slide.number}</span>
              )}
              {slide.duplicateOf && (
                <span className="inline-flex items-center gap-1 rounded-md bg-warn/90 px-1.5 py-0.5 text-[11px] font-medium text-black">
                  <Copy className="size-3" /> Duplicate of #{slide.duplicateOfNumber}
                </span>
              )}
              {slide.video ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/90 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  <Film className="size-3" /> Clip · {formatDuration(slide.duration)}
                </span>
              ) : (
                slide.motion && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] text-white backdrop-blur">
                    <Move3d className="size-3" /> In motion
                  </span>
                )
              )}
              {slide.manual && (
                <span className="inline-flex items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-fg">
                  <Hand className="size-3" /> Manual
                </span>
              )}
            </span>
          </button>

          {/* Selection checkbox */}
          <button
            type="button"
            role="checkbox"
            aria-checked={selected}
            aria-label={`Select slide ${slide.number ?? ''}`}
            onClick={onToggle}
            className={cn(
              'absolute right-2 top-2 flex size-6 items-center justify-center rounded-lg border transition-all',
              selected
                ? 'border-accent bg-accent text-accent-fg opacity-100'
                : 'border-white/70 bg-black/30 text-transparent opacity-0 backdrop-blur group-hover:opacity-100 focus-visible:opacity-100',
              selecting && 'opacity-100',
            )}
          >
            <Check className="size-3.5" strokeWidth={3} />
          </button>

          {(aiStatus === 'running' || aiStatus === 'queued') && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] text-white backdrop-blur" role="status">
              <Loader2 className={cn('size-3', aiStatus === 'running' && 'animate-spin')} /> {aiStatus === 'running' ? 'Describing' : 'Queued'}
            </span>
          )}
          {aiStatus === 'error' && (
            <Tooltip label={aiError ?? 'AI description failed'}>
              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-danger/90 px-1.5 py-0.5 text-[11px] text-white" tabIndex={0}>
                <AlertCircle className="size-3" /> AI failed
              </span>
            </Tooltip>
          )}
          <footer className="flex items-center gap-2 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              {insight && (
                <>
                  <p className="truncate text-[13px] font-medium" title={insight.caption}>
                    {insight.title}
                  </p>
                  {date && (
                    <p
                      className="mb-0.5 flex items-center gap-1 whitespace-nowrap text-[11px] text-accent-ink"
                      title={insight.date_source === 'stamp' ? `From the date stamp “${insight.date_text}”` : insight.date_reasoning}
                    >
                      {insight.date_source === 'stamp' ? <CalendarCheck className="size-3 shrink-0" aria-label="From the date stamp" /> : <CalendarClock className="size-3 shrink-0" aria-label="Estimated" />}
                      <span className="truncate font-mono tabular">{insight.date_source === 'estimate' ? `≈ ${date}` : date}</span>
                    </p>
                  )}
                </>
              )}
              <p className="truncate font-mono text-[12px] tabular">
                {formatTime(slide.start, true)}
                {!slide.manual && <span className="text-subtle"> → {formatTime(slide.end, true)}</span>}
              </p>
              <p className="truncate text-[11px] text-subtle">
                {slide.manual ? 'Captured frame' : formatDuration(slide.duration)}
                {img && ` · ${img.width}×${img.height}`}
                {low && (
                  <Tooltip label="Low confidence: check this one">
                    <span className="ml-1.5 inline-block size-1.5 rounded-full bg-warn align-middle" aria-label="Low confidence" tabIndex={-1} />
                  </Tooltip>
                )}
              </p>
            </div>
            <div className="flex shrink-0 gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
              {handleProps && (
                <Tooltip label="Reorder: Space, then arrow keys" side="top">
                  <button
                    type="button"
                    {...handleProps}
                    aria-label={`Reorder slide ${slide.number ?? ''}`}
                    className="cursor-grab rounded-lg p-1.5 text-subtle hover:bg-line hover:text-fg active:cursor-grabbing"
                  >
                    <GripVertical className="size-4" />
                  </button>
                </Tooltip>
              )}
              {[
                { label: slide.video ? 'Download clip' : 'Download', icon: Download, run: onDownload },
                { label: 'Copy image', icon: Clipboard, run: onCopy },
                { label: 'Remove', icon: Trash2, run: onDelete },
              ].map((a) => (
                <Tooltip key={a.label} label={a.label} side="top">
                  <motion.button
                    whileTap={{ scale: 0.85 }}
                    type="button"
                    aria-label={`${a.label} slide ${slide.number ?? ''}`}
                    onClick={a.run}
                    disabled={!img}
                    className="rounded-lg p-1.5 text-subtle hover:bg-line hover:text-fg disabled:opacity-30"
                  >
                    <a.icon className="size-4" />
                  </motion.button>
                </Tooltip>
              ))}
            </div>
          </footer>
        </motion.article>
      </div>
    )
  }),
)
