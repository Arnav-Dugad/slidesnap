export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 64 64" className="size-7" aria-hidden>
        <rect width="64" height="64" rx="15" className="fill-fg" />
        <rect x="13" y="22" width="30" height="21" rx="4" fill="none" stroke="var(--accent)" strokeOpacity=".5" strokeWidth="3" />
        <rect x="21" y="15" width="30" height="21" rx="4" fill="var(--accent)" />
        <path d="M27 31l5-6 4 4 3-3 6 5z" className="fill-bg" />
      </svg>
      <span className="text-[15px] font-semibold tracking-[-0.02em]">SlideSnap</span>
    </span>
  )
}
