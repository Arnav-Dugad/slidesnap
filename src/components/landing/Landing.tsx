import { motion } from 'framer-motion'
import { CalendarCheck, Film, Layers, ShieldCheck } from 'lucide-react'
import { HeroDemo } from './HeroDemo'
import { DropZone } from './DropZone'

const FEATURES = [
  { icon: Film, title: 'Photos, slides and clips', body: 'Finds every cut, crossfade and Ken Burns pan, and keeps video clips as clips.' },
  { icon: Layers, title: 'No duplicates', body: 'Spots a picture that appears again, even in a different window or framing.' },
  { icon: CalendarCheck, title: 'Dated and described', body: 'Optional AI reads camera date stamps and names each photo. Free on your PC.' },
  { icon: ShieldCheck, title: 'Private by design', body: 'Everything runs in your browser. Your video is never uploaded.' },
]

const item = {
  hidden: { opacity: 0, y: 16, filter: 'blur(6px)' },
  show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { type: 'spring' as const, stiffness: 200, damping: 24 } },
}

export function Landing({ dragging, onPick }: { dragging: boolean; onPick: () => void }) {
  return (
    <motion.div
      className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-4 pb-20 pt-6 sm:px-6 lg:pt-12"
      initial="hidden"
      animate="show"
      exit={{ opacity: 0, y: -10, transition: { duration: 0.2 } }}
      variants={{ show: { transition: { staggerChildren: 0.07 } } }}
    >
      <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-6">
        <div className="flex flex-col gap-6">
          <motion.span variants={item} className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted backdrop-blur">
            <span className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]" />
            Works offline · no sign-up · no upload
          </motion.span>
          <motion.h1 variants={item} className="text-[clamp(2.4rem,6vw,4.4rem)] font-semibold leading-[0.98] tracking-[-0.045em]">
            Every picture.
            <br />
            <span className="text-subtle">None of the</span>{' '}
            <span className="relative whitespace-nowrap">
              duplicates.
              <svg viewBox="0 0 300 20" className="absolute -bottom-2 left-0 w-full" aria-hidden preserveAspectRatio="none">
                <motion.path
                  d="M4 14 C 80 4, 200 4, 296 12"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.5, duration: 0.8, ease: 'easeOut' }}
                />
              </svg>
            </span>
          </motion.h1>
          <motion.p variants={item} className="max-w-md text-[17px] leading-relaxed text-muted">
            Drop in a slideshow or screen recording and get back every distinct photo or slide at full resolution, plus the video clips in it. Download one, a ZIP, or a PDF.
          </motion.p>
        </div>
        <motion.div variants={item}>
          <HeroDemo />
        </motion.div>
      </div>

      <motion.div variants={item}>
        <DropZone dragging={dragging} onPick={onPick} />
      </motion.div>

      <motion.ul variants={item} className="grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <li key={f.title} className="bg-bg/90 p-5 backdrop-blur">
            <f.icon className="size-5 text-accent-ink" aria-hidden />
            <h3 className="mt-3 text-sm font-medium">{f.title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{f.body}</p>
          </li>
        ))}
      </motion.ul>
    </motion.div>
  )
}
