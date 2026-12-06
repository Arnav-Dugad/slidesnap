/**
 * Service worker updates.
 *
 * A new version is installed in the background but only takes over when the
 * app is idle (landing page or an error screen), or when the user clicks
 * Reload. Taking over at once would delete the previous version's files from
 * the cache while a tab still runs it, so that tab could no longer start its
 * processing engine.
 */
import { registerSW } from 'virtual:pwa-register'
import { useApp } from './store/app'
import { toast } from './store/ui'

let waiting = false
let offered = false
let update: ((reload?: boolean) => Promise<void>) | null = null

const idle = () => {
  const { stage } = useApp.getState()
  return stage === 'landing' || stage === 'error'
}

function apply() {
  if (!waiting || !update) return
  if (idle()) {
    void update(true)
    return
  }
  if (offered) return
  offered = true
  toast(
    {
      kind: 'info',
      title: 'A new version of SlideSnap is ready',
      body: 'It loads next time you start over. Your finished slides are kept under Recent sessions.',
      action: { label: 'Reload now', run: () => void update?.(true) },
    },
    0,
  )
}

/** Reload into the newest version (used by error screens). */
export function reloadApp() {
  if (waiting && update) void update(true)
  else location.reload()
}

export function initPwa() {
  if (!('serviceWorker' in navigator)) return
  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      apply()
    },
    onRegisteredSW(_url, registration) {
      // Long-lived tabs check for a new version every hour.
      if (registration) setInterval(() => void registration.update().catch(() => {}), 60 * 60 * 1000)
    },
  })
  useApp.subscribe((s, prev) => {
    if (s.stage !== prev.stage && idle()) apply()
  })
}
