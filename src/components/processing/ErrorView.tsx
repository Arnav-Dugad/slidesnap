import { motion } from 'framer-motion'
import { Copy, FileWarning, RefreshCw, RotateCcw } from 'lucide-react'
import { reloadApp } from '../../pwa'
import { useApp } from '../../store/app'
import { toast } from '../../store/ui'
import { Button } from '../ui/Button'

export function ErrorView({ onPick }: { onPick: () => void }) {
  const error = useApp((s) => s.error)
  const reset = useApp((s) => s.reset)
  if (!error) return null
  return (
    <motion.section className="mx-auto w-full max-w-2xl px-4 py-10" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <motion.div layoutId="stage" role="alert" className="glass rounded-[28px] p-6 sm:p-8">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-danger/30 bg-danger/10 text-danger">
          <FileWarning className="size-6" />
        </span>
        <h1 className="mt-5 text-xl font-semibold tracking-tight">{error.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{error.body}</p>
        <ul className="mt-5 space-y-2">
          {error.hints.map((h) => {
            const cmd = h.match(/(ffmpeg .*)$/)?.[1]
            return (
              <li key={h} className="text-sm">
                {cmd ? (
                  <>
                    <span className="text-muted">{h.slice(0, h.indexOf(cmd))}</span>
                    <span className="mt-1.5 flex items-center gap-2 rounded-xl border border-line bg-bg-elev p-2 pl-3">
                      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs">{cmd}</code>
                      <button
                        aria-label="Copy command"
                        className="rounded-lg p-1.5 text-subtle hover:bg-line hover:text-fg"
                        onClick={() => navigator.clipboard.writeText(cmd).then(() => toast({ kind: 'success', title: 'Command copied' }))}
                      >
                        <Copy className="size-4" />
                      </button>
                    </span>
                  </>
                ) : (
                  <span className="text-muted">• {h}</span>
                )}
              </li>
            )
          })}
        </ul>
        <div className="mt-7 flex flex-wrap gap-2">
          {error.reload ? (
            <Button variant="primary" icon={<RefreshCw />} onClick={reloadApp}>
              Reload page
            </Button>
          ) : (
            <Button variant="primary" onClick={onPick}>
              Choose another video
            </Button>
          )}
          <Button variant="ghost" icon={<RotateCcw />} onClick={reset}>
            Start over
          </Button>
        </div>
      </motion.div>
    </motion.section>
  )
}
