import { motion } from 'framer-motion'
import { ArrowDownWideNarrow, CalendarCheck, Download, FilePlus2, Film, History, Images, Layers, RefreshCw, Search, Sparkles, X } from 'lucide-react'
import { useMemo } from 'react'
import { searchText, useAi } from '../../store/ai'
import { useApp } from '../../store/app'
import { useSlides } from '../../hooks/useSlides'
import { useUi } from '../../store/ui'
import { codecName, formatTime } from '../../lib/format'
import { Button } from '../ui/Button'
import { Gallery } from './Gallery'
import { Lightbox } from './Lightbox'
import { Timeline } from './Timeline'
import { Toolbar } from './Toolbar'
import { Celebration } from './Celebration'

export function ResultsView({ onPick }: { onPick: () => void }) {
  const showDuplicates = useApp((s) => s.showDuplicates)
  const pending = useApp((s) => s.pending)
  const meta = useApp((s) => s.meta)
  const posterUrl = useApp((s) => s.posterUrl)
  const fromHistory = useApp((s) => s.fromHistory)
  const setExportOpen = useUi((s) => s.setExportOpen)
  const setAiOpen = useUi((s) => s.setAiOpen)
  const setOrder = useApp((s) => s.setOrder)
  const insights = useAi((s) => s.insights)
  const query = useAi((s) => s.query)
  const setQuery = useAi((s) => s.setQuery)
  const aiBusy = useAi((s) => s.progress !== null)

  const { all, visible: shown } = useSlides()
  const unique = all.filter((s) => !s.duplicateOf).length
  const dups = all.length - unique
  const clips = all.filter((s) => s.video && !s.duplicateOf).length
  const moving = all.filter((s) => s.motion && !s.video).length
  const described = Object.keys(insights).length
  const dated = shown.filter((s) => insights[s.id]?.year).length
  // Search over AI titles, captions, tags and dates.
  const visible = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return shown
    return shown.filter((s) => {
      const text = searchText(insights[s.id])
      return words.every((w) => text.includes(w))
    })
  }, [shown, query, insights])

  /** Oldest first by AI date; undated photos keep their place at the end. */
  const sortByDate = () => {
    const key = (id: string) => {
      const i = insights[id]
      return i?.year ? i.year * 10000 + (i.month || 6) * 100 + (i.day || 15) : Infinity
    }
    const ids = all.map((s) => s.id)
    setOrder([...ids].sort((a, b) => key(a) - key(b) || ids.indexOf(a) - ids.indexOf(b)))
  }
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
            <span className="tabular">{unique}</span> unique picture{unique === 1 ? '' : 's'}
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
            {clips > 0 && (
              <span className="inline-flex items-center gap-1 text-xs">
                <Film className="size-3.5" /> {clips} video clip{clips === 1 ? '' : 's'}
              </span>
            )}
            {moving > 0 && <span className="text-xs">{moving} in motion</span>}
            {dated > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-accent-ink">
                <CalendarCheck className="size-3.5" /> {dated} dated
              </span>
            )}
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
        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:shrink-0">
          <Button variant="ghost" icon={<FilePlus2 />} onClick={onPick}>
            <span className="sm:hidden">New</span>
            <span className="hidden sm:inline">New video</span>
          </Button>
          <Button variant="ghost" icon={aiBusy ? <RefreshCw className="animate-spin" /> : <Sparkles />} onClick={() => setAiOpen(true)} disabled={!shown.length} aria-keyshortcuts="A">
            {aiBusy ? (
              'AI…'
            ) : (
              <>
                <span className={described ? '' : 'sm:hidden'}>AI</span>
                {!described && <span className="hidden sm:inline">Describe with AI</span>}
              </>
            )}
          </Button>
          <Button variant="primary" icon={<Download />} onClick={() => setExportOpen(true)} disabled={!visible.length} aria-keyshortcuts="E">
            Export
          </Button>
        </div>
      </motion.div>

      <Timeline />
      <Toolbar visible={visible} all={all} />

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 className="inline-flex items-center gap-2 text-sm font-medium text-muted">
          <Images className="size-4" /> {visible.length} shown
        </h2>
        {described > 0 ? (
          <div className="flex flex-1 items-center justify-end gap-2">
            <label className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search: beach, 2008, birthday…"
                aria-label="Search photos by AI description"
                className="h-8 w-full rounded-lg border border-line bg-bg-elev pl-8 pr-7 text-[13px] outline-none focus-visible:border-accent"
              />
              {query && (
                <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-fg">
                  <X className="size-3.5" />
                </button>
              )}
            </label>
            {dated > 1 && (
              <Button size="sm" variant="ghost" icon={<ArrowDownWideNarrow />} onClick={sortByDate}>
                Sort by date
              </Button>
            )}
          </div>
        ) : (
          <p className="hidden text-xs text-subtle sm:block">Click to open · Ctrl/⌘ or Shift-click to select · drag to reorder</p>
        )}
      </div>
      <Gallery slides={visible} />
      <Lightbox slides={visible} />
      <Celebration />
    </motion.section>
  )
}
