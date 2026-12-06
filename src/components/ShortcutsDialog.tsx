import { Fragment } from 'react'
import { SHORTCUTS } from '../hooks/useShortcuts'
import { useUi } from '../store/ui'
import { Dialog } from './ui/Dialog'
import { Kbd } from './ui/Kbd'

export function ShortcutsDialog() {
  const open = useUi((s) => s.shortcutsOpen)
  const setOpen = useUi((s) => s.setShortcutsOpen)
  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts" className="sm:max-w-2xl">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SHORTCUTS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-subtle">{g.title}</h3>
            <dl className="flex flex-col gap-1.5">
              {g.items.map((it) => (
                <div key={g.title + it.label} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-muted">{it.label}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {it.keys.map((k, i) => (
                      <Fragment key={k + i}>
                        {i > 0 && it.keys.length === 2 && !['Ctrl', '⌘'].includes(it.keys[0]) && <span className="text-xs text-subtle">/</span>}
                        <Kbd>{k}</Kbd>
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
