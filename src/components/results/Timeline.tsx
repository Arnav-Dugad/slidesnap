import { motion } from 'framer-motion'
import { Camera, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../../store/app'
import { toast, useUi } from '../../store/ui'
import { formatTime } from '../../lib/format'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'

const GRAPH_H = 88

/** Video scrubber with the difference graph underneath and draggable cut markers. */
export function Timeline() {
  const file = useApp((s) => s.file)
  const meta = useApp((s) => s.meta)
  const analysis = useApp((s) => s.analysis)
  const runs = useApp((s) => s.runs)
  const fromHistory = useApp((s) => s.fromHistory)
  const moveBoundary = useApp((s) => s.moveBoundary)
  const removeBoundary = useApp((s) => s.removeBoundary)
  const addManual = useApp((s) => s.addManual)
  const jump = useUi((s) => s.jump)

  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const timeLabel = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [videoOk, setVideoOk] = useState(true)
  const [drag, setDrag] = useState<{ i: number; t: number } | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const duration = meta?.duration || (analysis ? analysis.times[analysis.times.length - 1] : 0) || 1
  const editable = !fromHistory && !!file

  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!file) return setSrc(null)
    const url = URL.createObjectURL(file)
    setSrc(url)
    setVideoOk(true)
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Size tracking.
  useEffect(() => {
    const el = track.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  // Draw the difference graph.
  useEffect(() => {
    const c = canvas.current
    if (!c || !analysis || !width) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(width * dpr)
    c.height = Math.round(GRAPH_H * dpr)
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, GRAPH_H)
    const css = getComputedStyle(document.documentElement)
    const accent = css.getPropertyValue('--accent').trim() || '#c5f82a'
    const muted = css.getPropertyValue('--subtle').trim() || '#888'
    const line = css.getPropertyValue('--line-strong').trim() || '#444'
    const { d1, times, threshold } = analysis
    const sorted = Float32Array.from(d1).sort()
    const p98 = sorted[Math.floor(sorted.length * 0.98)] ?? 0.2
    const yMax = Math.max(threshold * 2.2, p98, 0.05)
    const x = (t: number) => (t / duration) * width
    const y = (v: number) => GRAPH_H - 4 - Math.min(1, v / yMax) * (GRAPH_H - 10)

    // Run bands.
    runs.forEach((r, i) => {
      ctx.fillStyle = r.duplicateOf !== null ? 'rgba(127,127,127,0.06)' : i % 2 ? 'rgba(127,127,127,0.07)' : 'rgba(127,127,127,0.12)'
      ctx.fillRect(x(r.start), 0, Math.max(1, x(r.end) - x(r.start)), GRAPH_H)
    })
    // Area.
    ctx.beginPath()
    ctx.moveTo(0, GRAPH_H)
    for (let i = 0; i < d1.length; i++) ctx.lineTo(x(times[i]), y(d1[i]))
    ctx.lineTo(x(times[times.length - 1] ?? 0), GRAPH_H)
    ctx.closePath()
    const grad = ctx.createLinearGradient(0, 0, 0, GRAPH_H)
    grad.addColorStop(0, accent + '55')
    grad.addColorStop(1, accent + '00')
    ctx.fillStyle = grad
    ctx.fill()
    // Line.
    ctx.beginPath()
    for (let i = 0; i < d1.length; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, x(times[i]), y(d1[i]))
    ctx.strokeStyle = muted
    ctx.lineWidth = 1
    ctx.stroke()
    // Peaks above threshold in accent.
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    for (let i = 1; i < d1.length; i++) {
      if (d1[i] <= threshold) continue
      ctx.beginPath()
      ctx.moveTo(x(times[i - 1]), y(d1[i - 1]))
      ctx.lineTo(x(times[i]), y(d1[i]))
      ctx.stroke()
    }
    // Threshold.
    ctx.setLineDash([3, 4])
    ctx.strokeStyle = line
    ctx.beginPath()
    ctx.moveTo(0, y(threshold))
    ctx.lineTo(width, y(threshold))
    ctx.stroke()
    ctx.setLineDash([])
  }, [analysis, runs, width, duration])

  // Playhead follows the video without re-rendering React.
  useEffect(() => {
    const v = video.current
    if (!v) return
    let raf = 0
    const tick = () => {
      const t = v.currentTime
      if (playhead.current) playhead.current.style.transform = `translateX(${(t / duration) * width}px)`
      if (timeLabel.current) timeLabel.current.textContent = formatTime(t, true)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [duration, width])

  useEffect(() => {
    if (jump && video.current) {
      video.current.currentTime = jump.t
      video.current.pause()
      track.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [jump])

  const seekFromEvent = useCallback(
    (clientX: number) => {
      const r = track.current!.getBoundingClientRect()
      const t = Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration))
      if (video.current) video.current.currentTime = t
    },
    [duration],
  )

  const markers = runs.slice(0, -1).map((r, i) => ({ i, t: (r.end + runs[i + 1].start) / 2 }))

  const step = (dir: number) => {
    const v = video.current
    if (!v) return
    v.pause()
    v.currentTime = Math.max(0, Math.min(duration, v.currentTime + dir / (meta?.fps || 30)))
  }

  const capture = async () => {
    const v = video.current
    if (!v || !editable) return
    v.pause()
    try {
      setBusy(true)
      const bmp = await createImageBitmap(v)
      await addManual(v.currentTime, bmp)
    } catch {
      toast({ kind: 'error', title: 'Couldn’t capture this frame' })
    } finally {
      setBusy(false)
    }
  }

  const togglePlay = () => {
    const v = video.current
    if (!v) return
    if (v.paused) void v.play()
    else v.pause()
  }

  // Space / , . / M shortcuts when the timeline has focus.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).dataset.marker) return
    if (e.key === ' ' || e.key === 'k') {
      e.preventDefault()
      togglePlay()
    } else if (e.key === ',' || e.key === 'ArrowLeft') {
      e.preventDefault()
      step(-1)
    } else if (e.key === '.' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(1)
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault()
      void capture()
    }
  }

  return (
    <section aria-label="Timeline editor" className="glass overflow-hidden rounded-3xl" onKeyDown={onKeyDown} data-timeline>
      <div className="grid gap-0 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="relative aspect-video bg-black lg:aspect-auto lg:min-h-[236px]">
          {src && videoOk ? (
            <video
              ref={video}
              src={src}
              className="absolute inset-0 size-full object-contain"
              playsInline
              muted
              preload="auto"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setVideoOk(false)}
              onClick={togglePlay}
              aria-label="Video preview"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/70">
              {fromHistory ? 'Drop the original video again to scrub and edit cuts.' : 'This browser can’t preview this video, but the timeline graph still works.'}
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <IconButton label={playing ? 'Pause' : 'Play'} shortcut="Space" onClick={togglePlay} disabled={!src || !videoOk} tooltipSide="top">
              {playing ? <Pause /> : <Play />}
            </IconButton>
            <IconButton label="Previous frame" shortcut="," size="sm" onClick={() => step(-1)} disabled={!src || !videoOk} tooltipSide="top">
              <SkipBack />
            </IconButton>
            <IconButton label="Next frame" shortcut="." size="sm" onClick={() => step(1)} disabled={!src || !videoOk} tooltipSide="top">
              <SkipForward />
            </IconButton>
            <span className="ml-1 font-mono text-sm tabular">
              <span ref={timeLabel}>0:00.0</span>
              <span className="text-subtle"> / {formatTime(duration, true)}</span>
            </span>
            <div className="ml-auto">
              <Button size="sm" variant="secondary" icon={<Camera />} onClick={capture} disabled={!editable || !videoOk || busy} aria-keyshortcuts="M">
                Capture this frame
              </Button>
            </div>
          </div>

          <div>
            <div
              ref={track}
              className="relative cursor-pointer touch-none select-none overflow-hidden rounded-xl border border-line bg-bg/40"
              style={{ height: GRAPH_H }}
              role="slider"
              tabIndex={0}
              aria-label="Seek video"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(video.current?.currentTime ?? 0)}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).dataset.marker) return
                ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                seekFromEvent(e.clientX)
              }}
              onPointerMove={(e) => {
                if (e.buttons && !(e.target as HTMLElement).dataset.marker && !drag) seekFromEvent(e.clientX)
              }}
            >
              <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden />
              <div ref={playhead} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-fg" aria-hidden>
                <span className="absolute -left-[4px] -top-1 size-[9px] rotate-45 bg-fg" />
              </div>
              {markers.map(({ i, t }) => {
                const shownT = drag?.i === i ? drag.t : t
                return (
                  <button
                    key={`${runs[i].key}|${runs[i + 1].key}`}
                    data-marker="1"
                    aria-label={`Cut at ${formatTime(t, true)} between slides. ${editable ? 'Drag or use arrow keys to move, Delete to remove.' : ''}`}
                    disabled={!editable}
                    className={cn(
                      'group absolute inset-y-0 z-10 -ml-[7px] w-[15px] cursor-ew-resize outline-none disabled:cursor-default',
                      focused === i && 'z-20',
                    )}
                    style={{ left: `${(shownT / duration) * 100}%` }}
                    onFocus={() => setFocused(i)}
                    onBlur={() => setFocused(null)}
                    onPointerDown={(e) => {
                      if (!editable) return
                      e.stopPropagation()
                      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                      setDrag({ i, t })
                    }}
                    onPointerMove={(e) => {
                      if (!drag || drag.i !== i) return
                      const r = track.current!.getBoundingClientRect()
                      const lo = runs[i].start + 0.1
                      const hi = runs[i + 1].end - 0.1
                      setDrag({ i, t: Math.max(lo, Math.min(hi, ((e.clientX - r.left) / r.width) * duration)) })
                    }}
                    onPointerUp={() => {
                      if (!drag || drag.i !== i) return
                      const moved = Math.abs(drag.t - t) > 0.05
                      setDrag(null)
                      if (moved) void moveBoundary(i, drag.t)
                      else if (video.current) video.current.currentTime = t
                    }}
                    onKeyDown={(e) => {
                      if (!editable) return
                      if (e.key === 'Delete' || e.key === 'Backspace') {
                        e.preventDefault()
                        void removeBoundary(i).then(() => toast({ kind: 'info', title: 'Cut removed', body: 'The two pictures were merged.' }))
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault()
                        const dt = (e.key === 'ArrowLeft' ? -1 : 1) / (analysis?.fps || 5)
                        void moveBoundary(i, Math.max(runs[i].start + 0.1, Math.min(runs[i + 1].end - 0.1, t + dt)))
                      }
                    }}
                  >
                    <span
                      className={cn(
                        'absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 rounded-full transition-colors',
                        drag?.i === i ? 'bg-accent' : 'bg-accent-ink/80 group-hover:bg-accent group-focus-visible:bg-accent',
                      )}
                    />
                    <span className="absolute left-1/2 top-1 size-2.5 -translate-x-1/2 rounded-full border-2 border-bg bg-accent-ink group-hover:scale-125 group-focus-visible:scale-125" />
                    {focused === i && editable && (
                      <motion.span
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-panel-solid px-1.5 py-0.5 font-mono text-[10px] text-muted shadow"
                      >
                        ← → move · Del remove
                      </motion.span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-subtle">
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3 rounded-sm bg-accent/60" /> change score
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-line-strong" /> threshold
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-[2px] rounded bg-accent-ink" /> cut
                </span>
              </span>
              <span>{editable ? 'Drag a cut to move it · focus it and press Delete to merge' : 'Read-only (saved session)'}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
