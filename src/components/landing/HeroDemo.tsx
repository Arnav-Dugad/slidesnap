import { motion, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'

/** Five abstract "slides" that live inside a video card, then unfold into a fan. */
const SLIDES = [
  { tint: '#c5f82a', kind: 'title' },
  { tint: '#8b9cff', kind: 'chart' },
  { tint: '#ff9a6b', kind: 'image' },
  { tint: '#5fe3c0', kind: 'bullets' },
  { tint: '#f6d06b', kind: 'quote' },
] as const

function SlideArt({ tint, kind }: { tint: string; kind: (typeof SLIDES)[number]['kind'] }) {
  return (
    <svg viewBox="0 0 160 90" className="size-full" aria-hidden>
      <rect width="160" height="90" fill="var(--panel-solid)" />
      <rect width="160" height="90" fill={tint} opacity="0.07" />
      {kind === 'title' && (
        <>
          <rect x="22" y="32" width="86" height="9" rx="3" fill="var(--fg)" opacity=".85" />
          <rect x="22" y="47" width="56" height="5" rx="2.5" fill="var(--fg)" opacity=".3" />
          <circle cx="128" cy="30" r="12" fill={tint} />
        </>
      )}
      {kind === 'chart' && (
        <>
          <rect x="16" y="14" width="60" height="6" rx="3" fill="var(--fg)" opacity=".7" />
          {[30, 48, 22, 60, 40, 52].map((h, i) => (
            <rect key={i} x={20 + i * 21} y={78 - h} width="13" height={h} rx="2" fill={tint} opacity={0.45 + i * 0.09} />
          ))}
        </>
      )}
      {kind === 'image' && (
        <>
          <rect x="14" y="14" width="74" height="62" rx="5" fill={tint} opacity=".55" />
          <path d="M14 66 l22-22 14 14 10-10 28 28 H14z" fill={tint} />
          <rect x="98" y="24" width="46" height="6" rx="3" fill="var(--fg)" opacity=".75" />
          <rect x="98" y="38" width="38" height="4" rx="2" fill="var(--fg)" opacity=".3" />
          <rect x="98" y="48" width="42" height="4" rx="2" fill="var(--fg)" opacity=".3" />
        </>
      )}
      {kind === 'bullets' && (
        <>
          <rect x="16" y="14" width="70" height="7" rx="3" fill="var(--fg)" opacity=".75" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <circle cx="21" cy={36 + i * 12} r="3" fill={tint} />
              <rect x="30" y={34 + i * 12} width={90 - i * 14} height="4" rx="2" fill="var(--fg)" opacity=".35" />
            </g>
          ))}
        </>
      )}
      {kind === 'quote' && (
        <>
          <text x="18" y="44" fontSize="34" fill={tint} fontFamily="Georgia, serif">“</text>
          <rect x="40" y="30" width="96" height="6" rx="3" fill="var(--fg)" opacity=".7" />
          <rect x="40" y="42" width="80" height="6" rx="3" fill="var(--fg)" opacity=".7" />
          <rect x="40" y="58" width="36" height="4" rx="2" fill={tint} opacity=".8" />
        </>
      )}
    </svg>
  )
}

export function HeroDemo() {
  const reduce = useReducedMotion()
  const [fanned, setFanned] = useState(!!reduce)
  useEffect(() => {
    if (reduce) return
    const id = setInterval(() => setFanned((f) => !f), 2800)
    const first = setTimeout(() => setFanned(true), 1400)
    return () => {
      clearInterval(id)
      clearTimeout(first)
    }
  }, [reduce])

  return (
    <div className="relative mx-auto aspect-[16/10] w-full max-w-[560px] select-none" aria-hidden>
      {SLIDES.map((s, i) => {
        const o = i - 2
        return (
          <motion.div
            key={i}
            className="absolute left-1/2 top-1/2 aspect-video w-[58%] overflow-hidden rounded-xl border border-line-strong shadow-card"
            style={{ x: '-50%', y: '-50%', zIndex: fanned ? 10 - Math.abs(o) : 10 + i }}
            animate={
              fanned
                ? { rotate: o * 9, x: `calc(-50% + ${o * 34}%)`, y: `calc(-50% + ${Math.abs(o) * 9 - 4}%)`, scale: 0.78 }
                : { rotate: 0, x: '-50%', y: '-50%', scale: 1 }
            }
            transition={{ type: 'spring', stiffness: 160, damping: 20, delay: fanned ? Math.abs(o) * 0.05 + i * 0.03 : (4 - i) * 0.03 }}
          >
            <SlideArt tint={s.tint} kind={s.kind} />
          </motion.div>
        )
      })}
      {/* Video chrome on top while the slides are "inside" the video */}
      <motion.div
        className="absolute left-1/2 top-1/2 z-30 aspect-video w-[58%] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line-strong"
        animate={{ opacity: fanned ? 0 : 1, scale: fanned ? 1.06 : 1 }}
        transition={{ duration: 0.35 }}
      >
        <div className="absolute inset-0 rounded-xl bg-gradient-to-t from-black/50 via-transparent to-transparent" />
        <div className="absolute inset-x-3 bottom-3 flex items-center gap-2">
          <svg viewBox="0 0 10 10" className="size-3 fill-white" aria-hidden>
            <path d="M2 1 L9 5 L2 9 Z" />
          </svg>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
            <motion.div
              className="h-full bg-accent"
              animate={{ width: fanned ? '100%' : ['0%', '100%'] }}
              transition={{ duration: fanned ? 0.2 : 1.3, ease: 'linear' }}
            />
          </div>
          <span className="font-mono text-[10px] text-white/80">MP4</span>
        </div>
      </motion.div>
      <motion.div
        className="absolute inset-x-0 bottom-0 z-40 flex justify-center"
        animate={{ opacity: fanned ? 1 : 0, y: fanned ? 0 : 8 }}
      >
        <span className="glass rounded-full px-3 py-1 font-mono text-[11px] text-muted">5 unique slides · 0 duplicates</span>
      </motion.div>
    </div>
  )
}
