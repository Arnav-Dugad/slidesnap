import { motion } from 'framer-motion'
import { Download, FilePlus2, History, Images, Layers, RefreshCw } from 'lucide-react'
import { useMemo } from 'react'
import { selectSlides, useApp } from '../../store/app'
import { useUi } from '../../store/ui'
import { codecName, formatTime } from '../../lib/format'
import { Button } from '../ui/Button'
import { Gallery } from './Gallery'
import { Lightbox } from './Lightbox'
import { Timeline } from './Timeline'
import { Toolbar } from './Toolbar'
import { Celebration } from './Celebration'

export function ResultsView({ onPick }: { onPick: () => void }) {
  const runs = useApp((s) => s.runs)
  const images = useApp((s) => s.images)
  const manual = useApp((s) => s.manual)
  const removed = useApp((s) => s.removed)
  const order = useApp((s) => s.order)
  const showDuplicates = useApp((s) => s.showDuplicates)
  const pending = useApp((s) => s.pending)
  const meta = useApp((s) => s.meta)
  const posterUrl = useApp((s) => s.posterUrl)
  const fromHistory = useApp((s) => s.fromHistory)
  const setExportOpen = useUi((s) => s.setExportOpen)

  const { all, visible } = useMemo(
    () => selectSlides({ runs, images, manual, removed, order, showDuplicates }),
    [runs, images, manual, removed, order, showDuplicates],
  )
  const unique = all.filter((s) => !s.duplicateOf).length
  const dups = all.length - unique
  const moving = all.filter((s) => s.motion).length
  const capturing = Object.keys(pending).length

  return (
    <motion.section
      className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pb-24 pt-2 sm:gap-5 sm:px-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
    >
      <motion.div layoutId="stage" className="glass flex flex-col gap-4 rounded-3xl p-4 sm:flex-row sm:items-center sm:p-5" transition={{ type: 'spring', stiffness: 200, damping: 28 }}>
        {posterUrl && <img src={posterUrl} alt="" className="hidden aspect-video w-36 shrink-0 rounded-xl border border-line object-cover sm:block" />}
        <div className="min-w-0 flex-1">
          <motion.h1
            className="text-2xl font-semibold tracking-tight sm:text-[28px]"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <span className="tabular">{unique}</span> unique slide{unique === 1 ? '' : 's'}
          </motion.h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span className="truncate" title={meta?.name}>
              {meta?.name}
            </span>
            {meta && <span className="font-mono text-xs text-subtle">{formatTime(meta.duration)} · {meta.width}×{meta.height} · {codecName(meta.codec)}</span>}
            {dups > 0 && (
              <span className="inline-flex items-center gap-1 text-xs">
                <Layers className="size-3.5" /> {dups} duplicate{dups === 1 ? '' : 's'} {showDuplicates ? 'shown' : 'hidden'}
              </span>
            )}
            {moving > 0 && <span className="text-xs">{moving} in motion</span>}
            {fromHistory && (
              <span className="inline-flex items-center gap-1 text-xs text-accent-ink">
                <History className="size-3.5" /> Saved session
              </span>
            )}
            {capturing > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs" role="status">
                <RefreshCw className="size-3.5 animate-spin" /> Capturing {capturing}…
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" icon={<FilePlus2 />} onClick={onPick} className="flex-1 sm:flex-none">
            New video
          </Button>
          <Button variant="primary" icon={<Download />} onClick={() => setExportOpen(true)} disabled={!visible.length} aria-keyshortcuts="E" className="flex-1 sm:flex-none">
            Export
          </Button>
        </div>
      </motion.div>

      <Timeline />
      <Toolbar visible={visible} all={all} />

      <div className="flex items-center justify-between px-1">
        <h2 className="inline-flex items-center gap-2 text-sm font-medium text-muted">
          <Images className="size-4" /> {visible.length} shown
        </h2>
        <p className="hidden text-xs text-subtle sm:block">Click to open · Ctrl/⌘ or Shift-click to select · drag to reorder</p>
      </div>
      <Gallery slides={visible} />
      <Lightbox slides={visible} />
      <Celebration />
    </motion.section>
  )
}
