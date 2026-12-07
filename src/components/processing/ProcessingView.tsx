import { motion } from 'framer-motion'
import { Lock, Pause, Play, X } from 'lucide-react'
import { useEffect } from 'react'
import { useApp } from '../../store/app'
import { loadResults } from '../../lazy'
import { formatEta } from '../../lib/format'
import { Button } from '../ui/Button'
import { ProgressRing } from '../ui/ProgressRing'
import { MetadataCard } from './MetadataCard'
import { LiveStrip } from './LiveStrip'

export function ProcessingView() {
  // Fetch the results screen while the video is processing.
  useEffect(() => void loadResults(), [])
  const stage = useApp((s) => s.stage)
  const meta = useApp((s) => s.meta)
  const posterUrl = useApp((s) => s.posterUrl)
  const progress = useApp((s) => s.progress)
  const paused = useApp((s) => s.paused)
  const live = useApp((s) => s.live)
  const images = useApp((s) => s.images)
  const runs = useApp((s) => s.runs)
  const { pause, resume, cancel } = useApp.getState()

  const loading = stage === 'loading'
  const scanFrac = progress?.phase === 'scan' ? progress.done / Math.max(1, progress.total) : 1
  const grabFrac = progress?.phase === 'grab' ? progress.done / Math.max(1, progress.total) : 0
  const overall = loading ? 0 : progress?.phase === 'grab' ? 0.85 + 0.15 * grabFrac : 0.85 * scanFrac
  const label = loading ? 'Reading video…' : progress?.phase === 'grab' ? 'Capturing full-resolution pictures' : 'Scanning frames'

  // During pass 2, show the final images as they arrive (live previews until the first one).
  const finals = progress?.phase === 'grab' ? runs.filter((r) => images[r.key]).map((r) => ({ id: r.key, t: r.start, url: images[r.key].thumbUrl })) : []
  const strip = finals.length ? finals : live

  return (
    <motion.section
      className="mx-auto w-full max-w-5xl px-4 pb-16 pt-4 sm:px-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      aria-busy="true"
      aria-label="Processing video"
    >
      <motion.div layoutId="stage" className="glass overflow-hidden rounded-[28px]" transition={{ type: 'spring', stiffness: 200, damping: 28 }}>
        <div className="grid gap-8 p-5 sm:p-8 md:grid-cols-[1.25fr_1fr]">
          <MetadataCard meta={meta} posterUrl={posterUrl} />
          <div className="flex flex-col items-center justify-center gap-5 md:border-l md:border-line md:pl-8">
            <ProgressRing value={overall} indeterminate={loading}>
              <span className="font-mono text-4xl font-medium tabular tracking-tight">{loading ? '—' : `${Math.floor(overall * 100)}%`}</span>
              <span className="mt-1 text-xs text-muted">{paused ? 'Paused' : progress ? formatEta(progress.eta) : 'Starting…'}</span>
            </ProgressRing>
            <div className="text-center">
              <p className="text-sm font-medium">{label}</p>
              <p className="mt-1 font-mono text-xs text-subtle tabular" aria-hidden>
                {progress ? `${progress.rateLabel} · ${progress.samples.toLocaleString()} samples` : ' '}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                icon={paused ? <Play /> : <Pause />}
                onClick={paused ? resume : pause}
                disabled={loading || progress?.phase === 'grab'}
                aria-keyshortcuts="Space"
              >
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button size="sm" variant="ghost" icon={<X />} onClick={cancel} aria-keyshortcuts="Escape">
                Cancel
              </Button>
            </div>
            <p className="inline-flex items-center gap-1.5 text-xs text-subtle">
              <Lock className="size-3.5 text-accent-ink" aria-hidden /> Processed locally. Nothing is uploaded.
            </p>
          </div>
        </div>
        <div className="border-t border-line bg-bg/30 px-5 py-4 sm:px-8">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-medium">Pictures found</h2>
            <span className="font-mono text-xs text-subtle tabular">{strip.length}</span>
          </div>
          <LiveStrip items={strip} />
        </div>
      </motion.div>
    </motion.section>
  )
}
