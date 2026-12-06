import { useUi } from '../../store/ui'

/** Visually hidden live region for screen-reader progress announcements. */
export function Announcer() {
  const msg = useUi((s) => s.announcement)
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {msg}
    </div>
  )
}
