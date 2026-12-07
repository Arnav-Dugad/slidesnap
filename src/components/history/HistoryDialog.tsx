import { AnimatePresence, motion } from 'framer-motion'
import { Clock, Film, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { clearHistory, deleteSession, listSessions, openSession, type SessionSummary } from '../../store/history'
import { toast, useUi } from '../../store/ui'
import { formatTime } from '../../lib/format'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'

function ago(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`
  return new Date(ts).toLocaleDateString()
}

export function HistoryDialog() {
  const open = useUi((s) => s.historyOpen)
  const setOpen = useUi((s) => s.setHistoryOpen)
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})

  const refresh = useCallback(async () => setSessions(await listSessions()), [])
  useEffect(() => {
    if (open) void refresh()
  }, [open, refresh])

  useEffect(() => {
    if (!sessions) return
    const urls: Record<string, string> = {}
    for (const s of sessions) if (s.thumb) urls[s.id] = URL.createObjectURL(s.thumb)
    setThumbs(urls)
    return () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u))
  }, [sessions])

  const onOpen = async (id: string) => {
    setOpen(false)
    const ok = await openSession(id)
    if (!ok) toast({ kind: 'error', title: 'That session is gone', body: 'It may have been cleared by the browser.' })
  }
  const onDelete = async (id: string) => {
    await deleteSession(id)
    await refresh()
  }
  const onClear = async () => {
    await clearHistory()
    await refresh()
    toast({ kind: 'info', title: 'History cleared' })
  }

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="Recent sessions"
      description="Saved in this browser only. Pictures are kept; the video itself is not."
      footer={
        sessions?.length ? (
          <Button variant="danger" size="sm" icon={<Trash2 />} onClick={onClear}>
            Clear all
          </Button>
        ) : undefined
      }
    >
      {sessions === null ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-16 rounded-2xl" />
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <Clock className="size-8 text-subtle" aria-hidden />
          <p className="text-sm font-medium">No sessions yet</p>
          <p className="max-w-xs text-xs text-subtle">Finished extractions appear here so you can come back to the pictures later.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          <AnimatePresence initial={false}>
            {sessions.map((s) => (
              <motion.li
                key={s.id}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20, height: 0, marginBottom: -8 }}
                className="group flex items-center gap-3 rounded-2xl border border-line p-2 pr-3 transition-colors hover:border-line-strong hover:bg-line/30"
              >
                <button onClick={() => onOpen(s.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left">
                  {thumbs[s.id] ? (
                    <img src={thumbs[s.id]} alt="" className="aspect-video w-20 shrink-0 rounded-lg border border-line object-cover" />
                  ) : (
                    <span className="flex aspect-video w-20 shrink-0 items-center justify-center rounded-lg border border-line bg-bg-elev">
                      <Film className="size-4 text-subtle" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block text-xs text-subtle">
                      {s.slideCount} picture{s.slideCount === 1 ? '' : 's'} · {formatTime(s.duration)} · {ago(s.updatedAt)}
                    </span>
                  </span>
                </button>
                <button
                  aria-label={`Delete session ${s.name}`}
                  onClick={() => onDelete(s.id)}
                  className="rounded-lg p-2 text-subtle opacity-100 transition hover:bg-danger/10 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                >
                  <Trash2 className="size-4" />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </Dialog>
  )
}
