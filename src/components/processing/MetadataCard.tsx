import { motion } from 'framer-motion'
import { Cpu, MonitorPlay } from 'lucide-react'
import type { VideoMeta } from '../../worker/protocol'
import { codecName, formatBytes, formatTime, resolutionLabel } from '../../lib/format'

export function MetadataCard({ meta, posterUrl, compact = false }: { meta: VideoMeta | null; posterUrl: string | null; compact?: boolean }) {
  const rows: Array<[string, string]> = meta
    ? [
        ['Duration', formatTime(meta.duration, true)],
        ['Resolution', resolutionLabel(meta.width, meta.height)],
        ['Frame rate', meta.fps ? `${meta.fps.toFixed(meta.fps % 1 ? 2 : 0)} fps` : '—'],
        ['Codec', codecName(meta.codec)],
        ['Size', formatBytes(meta.size)],
      ]
    : []
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-line bg-bg-elev">
        {posterUrl ? (
          <motion.img
            src={posterUrl}
            alt={meta ? `First frame of ${meta.name}` : 'Video poster'}
            className="size-full object-contain"
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
          />
        ) : (
          <div className="skeleton size-full" />
        )}
        {meta && (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white backdrop-blur">
            {meta.decoder === 'webcodecs' ? <Cpu className="size-3" /> : <MonitorPlay className="size-3" />}
            {meta.decoder === 'webcodecs' ? (meta.hardwareDecode ? 'WebCodecs · hardware decode' : 'WebCodecs') : 'Compatibility mode'}
          </span>
        )}
      </div>
      <div className="min-w-0">
        {meta ? (
          <p className="truncate text-[15px] font-medium" title={meta.name}>
            {meta.name}
          </p>
        ) : (
          <div className="skeleton h-5 w-2/3 rounded" />
        )}
        {!compact && (
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {(meta ? rows : Array.from({ length: 5 }, () => ['', ''])).map(([k, v], i) => (
              <div key={k || i} className="min-w-0">
                <dt className="text-[11px] uppercase tracking-wider text-subtle">{k || <span className="skeleton inline-block h-3 w-12 rounded" />}</dt>
                <dd className="truncate font-mono text-[13px] tabular">{v || <span className="skeleton mt-1 inline-block h-4 w-20 rounded" />}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  )
}
