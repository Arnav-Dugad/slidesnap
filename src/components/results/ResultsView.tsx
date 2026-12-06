import { motion } from 'framer-motion'
import { selectSlides, useApp } from '../../store/app'
import { formatTime } from '../../lib/format'

export function ResultsView() {
  const s = useApp()
  const { visible } = selectSlides(s)
  return (
    <motion.section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <motion.div layoutId="stage" className="glass rounded-[28px] p-6">
        <h1 className="text-xl font-semibold">{visible.length} slides</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visible.map((sl) => (
            <figure key={sl.id} className="overflow-hidden rounded-xl border border-line" data-testid="slide">
              {sl.image ? <img src={sl.image.thumbUrl} alt={`Slide ${sl.number}`} className="w-full" /> : <div className="skeleton aspect-video" />}
              <figcaption className="p-2 font-mono text-xs">
                #{sl.number} · {formatTime(sl.start, true)}–{formatTime(sl.end, true)} · {sl.image?.width}×{sl.image?.height}
              </figcaption>
            </figure>
          ))}
        </div>
      </motion.div>
    </motion.section>
  )
}
