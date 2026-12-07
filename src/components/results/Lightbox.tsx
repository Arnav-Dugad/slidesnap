import { AnimatePresence, motion, useMotionValue, animate, usePresence } from 'framer-motion'
import { ChevronLeft, ChevronRight, Clipboard, Download, Locate, Minus, Pause, Play, Plus, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { insightDate } from '../../ai/insight'
import { useAi } from '../../store/ai'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { copySlide, downloadSlide } from '../../export/actions'
import { useApp, type Slide } from '../../store/app'
import { toast, useUi } from '../../store/ui'
import { formatDuration, formatTime } from '../../lib/format'
import { IconButton } from '../ui/IconButton'
import { Button } from '../ui/Button'

const MAX_ZOOM = 8

/** AI title, caption, date and tags, with the title and date editable (models misread stamps). */
function InsightPanel({ id }: { id: string }) {
  const insight = useAi((s) => s.insights[id])
  const edit = useAi((s) => s.edit)
  const [date, setDate] = useState('')
  useEffect(() => setDate(insightDate(insight)), [insight])
  if (!insight) return null
  const commitDate = () => {
    const m = /^\s*(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?\s*$/.exec(date)
    if (!date.trim()) edit(id, { year: 0, month: 0, day: 0, date_source: 'unknown' })
    else if (m) edit(id, { year: +m[1], month: +(m[2] ?? 0), day: +(m[3] ?? 0), date_confidence: 'high', date_reasoning: 'Set by hand.' })
    else setDate(insightDate(insight))
  }
  const source = insight.edited && insight.date_reasoning === 'Set by hand.' ? 'set by hand' : insight.date_source === 'stamp' ? `date stamp “${insight.date_text}”` : insight.date_source === 'estimate' ? `estimated (${insight.date_confidence} confidence)` : 'no date'
  return (
    <div className="flex flex-col gap-1.5 border-t border-white/10 px-4 py-3 text-white sm:px-6">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 shrink-0 text-white/50" aria-hidden />
        <input
          value={insight.title}
          onChange={(e) => edit(id, { title: e.target.value })}
          aria-label="Photo title"
          className="min-w-0 flex-1 rounded bg-transparent px-1 text-base font-semibold outline-none hover:bg-white/5 focus-visible:bg-white/10"
        />
      </div>
      <p className="text-sm leading-relaxed text-white/75">{insight.caption}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-white/60">
        <label className="inline-flex items-center gap-1.5">
          Date
          <input
            value={date}
            onChange={(e) => setDate(e.target.value)}
            onBlur={commitDate}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            placeholder="YYYY-MM-DD"
            aria-label="Date taken (year, year-month or full date)"
            className="w-28 rounded bg-white/10 px-1.5 py-0.5 font-mono text-white outline-none focus-visible:ring-1 focus-visible:ring-white/40"
          />
        </label>
        <span title={insight.date_reasoning}>{source}</span>
        {insight.people > 0 && <span>{insight.people} {insight.people === 1 ? 'person' : 'people'}</span>}
        <span className="flex flex-wrap gap-1">
          {insight.tags.map((t) => (
            <span key={t} className="rounded-md bg-white/10 px-1.5 py-0.5">
              {t}
            </span>
          ))}
        </span>
      </div>
    </div>
  )
}

/**
 * Plays a clip's stretch of the source video on a loop, cropped like its still
 * (CSS object-view-box where supported; elsewhere the whole frame shows).
 */
function ClipPlayer({ slide, file }: { slide: Slide; file: File }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [[vw, vh], setSize] = useState([0, 0])
  const [pos, setPos] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const start = slide.start + 0.02
  const end = slide.end - 0.06
  const dur = Math.max(0.1, end - start)
  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  useEffect(() => {
    const v = ref.current
    if (!v || !url) return
    let handle = 0
    let stop = false
    const check = (now?: number, meta?: VideoFrameCallbackMetadata) => {
      if (stop) return
      const t = meta?.mediaTime ?? v.currentTime
      if (t >= end || t < start - 0.5) v.currentTime = start
      setPos(Math.min(dur, Math.max(0, t - start)))
      handle = 'requestVideoFrameCallback' in v ? v.requestVideoFrameCallback(check) : window.setTimeout(check, 50)
      void now
    }
    const begin = () => {
      v.currentTime = start
      // With sound if the browser allows it, else muted.
      void v.play().catch(() => {
        v.muted = true
        setMuted(true)
        void v.play().catch(() => {})
      })
      check()
    }
    if (v.readyState >= 1) begin()
    else v.addEventListener('loadedmetadata', begin, { once: true })
    return () => {
      stop = true
      if ('cancelVideoFrameCallback' in v) v.cancelVideoFrameCallback(handle)
      else clearTimeout(handle)
      v.removeEventListener('loadedmetadata', begin)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, slide.start, slide.end])
  const toggle = () => {
    const v = ref.current
    if (!v) return
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }
  const seekTo = (frac: number) => {
    const v = ref.current
    if (!v) return
    v.currentTime = start + Math.min(1, Math.max(0, frac)) * dur
    setPos(v.currentTime - start)
  }
  const info = slide.image
  const c = info?.crop
  const style: React.CSSProperties & { objectViewBox?: string } = {
    aspectRatio: info ? `${info.width} / ${info.height}` : undefined,
    width: info?.width,
    height: 'auto',
  }
  if (c && vw) style.objectViewBox = `inset(${c.y}px ${vw - c.x - c.w}px ${vh - c.y - c.h}px ${c.x}px)`
  return (
    <div data-clip-player className="group/clip relative max-w-full">
      <video
        ref={ref}
        src={url ?? undefined}
        playsInline
        muted={muted}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => setSize([e.currentTarget.videoWidth, e.currentTarget.videoHeight])}
        className="block max-h-[calc(100dvh-var(--chrome))] max-w-full cursor-pointer rounded-lg bg-black object-contain shadow-2xl"
        style={style}
        aria-label={`Clip ${slide.number ?? ''}, ${formatDuration(slide.duration)}`}
      />
      {/* Clip-relative controls (the native ones would show the whole source video). */}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 rounded-b-lg bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 pb-2.5 pt-10 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover/clip:opacity-100 sm:group-focus-within/clip:opacity-100">
        <button type="button" onClick={toggle} aria-label={playing ? 'Pause clip' : 'Play clip'} className="rounded-md p-1 hover:bg-white/15">
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Position in clip"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur * 10) / 10}
          aria-valuenow={Math.round(pos * 10) / 10}
          aria-valuetext={`${formatTime(pos, true)} of ${formatTime(dur, true)}`}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            seekTo((e.clientX - r.left) / r.width)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              e.stopPropagation()
              seekTo((pos + (e.key === 'ArrowLeft' ? -1 : 1)) / dur)
            }
          }}
          className="relative h-1.5 flex-1 cursor-pointer rounded-full bg-white/25 outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <div className="h-full rounded-full bg-accent" style={{ width: `${(pos / dur) * 100}%` }} />
        </div>
        <span className="font-mono text-[11px] tabular text-white/85">
          {formatTime(pos, true)} / {formatTime(dur, true)}
        </span>
        <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} className="rounded-md p-1 hover:bg-white/15">
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
      </div>
    </div>
  )
}

export function Lightbox({ slides }: { slides: Slide[] }) {
  const id = useUi((s) => s.lightbox)
  const setLightbox = useUi((s) => s.setLightbox)
  const index = slides.findIndex((s) => s.id === id)
  const slide = index >= 0 ? slides[index] : null
  const open = !!slide
  // The open picture left the list (removed, filtered out): close properly,
  // or the app would think the viewer is still open and ignore shortcuts.
  useEffect(() => {
    if (id && !slide) setLightbox(null)
  }, [id, slide, setLightbox])
  // Scroll lock follows "open", not the viewer's lifetime: the viewer stays
  // mounted while it fades out, and must not keep the page locked.
  // The last focused element outside any overlay: where focus returns on close
  // (usually the picture's card). Read before the viewer moves focus to Close.
  const lastFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement
      if (t instanceof HTMLElement && !t.closest('[aria-modal="true"]')) lastFocus.current = t
    }
    document.addEventListener('focusin', onFocus)
    return () => document.removeEventListener('focusin', onFocus)
  }, [])
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    const opener = lastFocus.current
    return () => {
      document.body.style.overflow = ''
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open])
  return createPortal(
    <AnimatePresence>{slide && <Viewer key="lb" slide={slide} index={index} slides={slides} onClose={() => setLightbox(null)} onGo={(i) => setLightbox(slides[i].id)} />}</AnimatePresence>,
    document.body,
  )
}

function Viewer({ slide, index, slides, onClose, onGo }: { slide: Slide; index: number; slides: Slide[]; onClose: () => void; onGo: (i: number) => void }) {
  // Removal is ours to signal: after browsing with the arrows, the shared
  // card-to-viewer image never reports its exit as finished, which left an
  // invisible full-screen viewer behind (eating clicks and scrolling).
  const [isPresent, safeToRemove] = usePresence()
  useEffect(() => {
    if (isPresent) return
    const t = setTimeout(() => safeToRemove?.(), 260)
    return () => clearTimeout(t)
  }, [isPresent, safeToRemove])
  const removeSlides = useApp((s) => s.removeSlides)
  const file = useApp((s) => s.file)
  const hasInsight = useAi((s) => !!s.insights[slide.id])
  const restoreSlides = useApp((s) => s.restoreSlides)
  const jumpTo = useUi((s) => s.jumpTo)
  const stage = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const scale = useMotionValue(1)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const [zoom, setZoom] = useState(1)
  const [fullLoaded, setFullLoaded] = useState(false)

  const [fullUrl, setFullUrl] = useState<string | null>(null)
  const blob = slide.image?.blob
  useEffect(() => {
    if (!blob) return setFullUrl(null)
    const url = URL.createObjectURL(blob)
    setFullUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [blob])
  useEffect(() => {
    setFullLoaded(false)
    reset(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide.id])

  const reset = (anim = true) => {
    setZoom(1)
    if (anim) {
      animate(scale, 1, { type: 'spring', stiffness: 300, damping: 30 })
      animate(x, 0, { type: 'spring', stiffness: 300, damping: 30 })
      animate(y, 0, { type: 'spring', stiffness: 300, damping: 30 })
    } else {
      scale.set(1)
      x.set(0)
      y.set(0)
    }
  }

  /** Zoom around a point given in stage coordinates (relative to centre). */
  const zoomTo = (next: number, cx = 0, cy = 0) => {
    const z = Math.max(1, Math.min(MAX_ZOOM, next))
    const k = z / scale.get()
    const nx = cx - (cx - x.get()) * k
    const ny = cy - (cy - y.get()) * k
    setZoom(z)
    if (z === 1) return reset()
    animate(scale, z, { type: 'spring', stiffness: 400, damping: 35 })
    animate(x, nx, { type: 'spring', stiffness: 400, damping: 35 })
    animate(y, ny, { type: 'spring', stiffness: 400, damping: 35 })
  }

  const prev = () => index > 0 && onGo(index - 1)
  const next = () => index < slides.length - 1 && onGo(index + 1)

  // Focus Close once, when the viewer opens (not on every render: that would
  // pull focus out of the title/date fields while typing).
  useEffect(() => closeBtn.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing in the title/date fields must not navigate or zoom.
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [role=slider]') && e.key !== 'Escape') return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      } else if (e.key === 'ArrowLeft') prev()
      else if (e.key === 'ArrowRight') next()
      else if (e.key === '+' || e.key === '=') zoomTo(scale.get() * 1.5)
      else if (e.key === '-') zoomTo(scale.get() / 1.5)
      else if (e.key === '0') reset()
      else return
      e.preventDefault()
    }
    if (!isPresent) return // closing: keys belong to the page again
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // Wheel zoom + pointer pan + pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; zoom: number } | null>(null)
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null)
  const center = (cx: number, cy: number) => {
    const r = stage.current!.getBoundingClientRect()
    return [cx - r.left - r.width / 2, cy - r.top - r.height / 2] as const
  }
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const [cx, cy] = center(e.clientX, e.clientY)
      zoomTo(scale.get() * Math.exp(-e.deltaY * 0.0022), cx, cy)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const info = slide.image
  // Space taken by the header, footer and (when there is one) the AI panel.
  const chrome = hasInsight ? 300 : 180
  return (
    <motion.div
      style={{ '--chrome': `${chrome}px`, pointerEvents: isPresent ? undefined : 'none' } as React.CSSProperties}
      className="fixed inset-0 z-[120] flex flex-col bg-black/85 backdrop-blur-xl"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      role="dialog"
      aria-modal="true"
      aria-label={`Slide ${slide.number ?? ''} viewer`}
    >
      <header className="flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white sm:px-5">
        <span className="font-mono text-sm tabular">
          {slide.number !== null ? `#${slide.number}` : 'Duplicate'} <span className="text-white/50">· {index + 1}/{slides.length}</span>
        </span>
        <div className="ml-auto flex items-center gap-1 [&_button]:text-white/80 [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
          <IconButton label="Zoom out" shortcut="−" onClick={() => zoomTo(zoom / 1.5)} size="sm">
            <Minus />
          </IconButton>
          <span className="w-12 text-center font-mono text-xs tabular text-white/70">{Math.round(zoom * 100)}%</span>
          <IconButton label="Zoom in" shortcut="+" onClick={() => zoomTo(zoom * 1.5)} size="sm">
            <Plus />
          </IconButton>
          <IconButton ref={closeBtn} label="Close" shortcut="Esc" onClick={onClose}>
            <X />
          </IconButton>
        </div>
      </header>

      <div
        ref={stage}
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        onDoubleClick={(e) => {
          const [cx, cy] = center(e.clientX, e.clientY)
          zoomTo(zoom > 1 ? 1 : 2.5, cx, cy)
        }}
        onPointerDown={(e) => {
          // Leave the clip player and its controls alone.
          if ((e.target as HTMLElement).closest('[data-clip-player]')) return
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          swipe.current = pointers.current.size === 1 && scale.get() <= 1.01 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()]
            pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: scale.get() }
          }
        }}
        onPointerMove={(e) => {
          const prevP = pointers.current.get(e.pointerId)
          if (!prevP) return
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pinch.current && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()]
            const z = Math.max(1, Math.min(MAX_ZOOM, (pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist))
            scale.set(z)
            setZoom(z)
          } else if (scale.get() > 1) {
            x.set(x.get() + e.clientX - prevP.x)
            y.set(y.get() + e.clientY - prevP.y)
          } else if (swipe.current) {
            // Not zoomed: the picture follows a horizontal swipe a little.
            x.set((e.clientX - swipe.current.x) * 0.35)
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId)
          if (pointers.current.size < 2) pinch.current = null
          // Swipe left/right (not zoomed) for the next/previous picture.
          const sw = swipe.current
          swipe.current = null
          if (sw && scale.get() <= 1.01) {
            const dx = e.clientX - sw.x
            const dy = e.clientY - sw.y
            if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy) && performance.now() - sw.t < 800) {
              if (dx < 0) next()
              else prev()
            }
          }
          if (scale.get() <= 1.01) reset()
        }}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      >
        <div className="absolute inset-0 flex items-center justify-center p-3 sm:p-10">
          {info && slide.video && file ? (
            <ClipPlayer slide={slide} file={file} />
          ) : info ? (
            <motion.div style={{ scale, x, y }} className="relative flex max-h-full max-w-full cursor-grab items-center justify-center active:cursor-grabbing">
              {/* A plain zoom-in, keyed per picture. (A shared card-to-viewer
                  morph left closed viewers stuck on screen and threw layout
                  errors when browsing quickly.) */}
              <motion.img
                key={slide.id}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                src={info.thumbUrl}
                alt={`Slide ${slide.number ?? ''} at ${formatTime(slide.t)}`}
                className="max-h-[calc(100dvh-var(--chrome))] max-w-full rounded-lg object-contain shadow-2xl"
                style={{ aspectRatio: `${info.width} / ${info.height}`, width: info.width, height: 'auto' }}
                draggable={false}
              />
              {fullUrl && (
                <img
                  src={fullUrl}
                  alt=""
                  aria-hidden
                  draggable={false}
                  onLoad={() => setFullLoaded(true)}
                  className="absolute inset-0 size-full rounded-lg object-contain transition-opacity duration-300"
                  style={{ opacity: fullLoaded ? 1 : 0 }}
                />
              )}
            </motion.div>
          ) : (
            <div className="skeleton aspect-video w-2/3 rounded-lg" />
          )}
        </div>
        {index > 0 && (
          <button aria-label="Previous" onClick={prev} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2.5 text-white backdrop-blur hover:bg-white/20 sm:left-5">
            <ChevronLeft className="size-5" />
          </button>
        )}
        {index < slides.length - 1 && (
          <button aria-label="Next" onClick={next} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2.5 text-white backdrop-blur hover:bg-white/20 sm:right-5">
            <ChevronRight className="size-5" />
          </button>
        )}
      </div>

      <InsightPanel id={slide.id} />
      <motion.footer
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.1 }}
        className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white sm:px-6"
      >
        <dl className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[12px] tabular text-white/70">
          <div>
            <dt className="sr-only">On screen</dt>
            <dd>
              {formatTime(slide.start, true)} → {formatTime(slide.end, true)} ({formatDuration(slide.duration)})
            </dd>
          </div>
          {info && (
            <>
              <div>
                <dt className="sr-only">Resolution</dt>
                <dd>
                  {info.width}×{info.height}
                </dd>
              </div>
              <div>
                <dt className="inline">sharpness </dt>
                <dd className="inline">{Math.round(info.sharpness)}</dd>
              </div>
            </>
          )}
          <div>
            <dt className="inline">confidence </dt>
            <dd className="inline">{Math.round(slide.confidence * 100)}%</dd>
          </div>
        </dl>
        <div className="ml-auto flex flex-wrap gap-2 [&_button]:border-white/15 [&_button]:bg-white/10 [&_button]:text-white">
          <Button
            size="sm"
            icon={<Locate />}
            onClick={() => {
              onClose()
              jumpTo(slide.start + Math.min(0.05, slide.duration / 2))
            }}
          >
            Jump to {formatTime(slide.start)}
          </Button>
          <Button size="sm" icon={<Clipboard />} onClick={() => void copySlide(slide)}>
            Copy
          </Button>
          <Button size="sm" icon={<Download />} onClick={() => void downloadSlide(slide)}>
            Download
          </Button>
          <Button
            size="sm"
            icon={<Trash2 />}
            onClick={() => {
              removeSlides([slide.id])
              toast({ kind: 'info', title: 'Removed', action: { label: 'Undo', run: () => restoreSlides([slide.id]) } }, 6000)
              if (slides.length <= 1) onClose()
              else onGo(index < slides.length - 1 ? index + 1 : index - 1)
            }}
          >
            Remove
          </Button>
        </div>
      </motion.footer>
    </motion.div>
  )
}
