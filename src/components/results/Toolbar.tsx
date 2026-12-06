import { AnimatePresence, motion } from 'framer-motion'
import { CheckSquare, Square, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp, type Slide } from '../../store/app'
import { PRESETS, presetFor, type PresetKey } from '../../engine/stats'
import { toast } from '../../store/ui'
import { Segmented } from '../ui/Segmented'
import { Slider } from '../ui/Slider'
import { Switch } from '../ui/Switch'
import { Button } from '../ui/Button'

export function Toolbar({ visible, all }: { visible: Slide[]; all: Slide[] }) {
  const sensitivity = useApp((s) => s.sensitivity)
  const setSensitivity = useApp((s) => s.setSensitivity)
  const showDuplicates = useApp((s) => s.showDuplicates)
  const setShowDuplicates = useApp((s) => s.setShowDuplicates)
  const smartCrop = useApp((s) => s.smartCrop)
  const setSmartCrop = useApp((s) => s.setSmartCrop)
  const selection = useApp((s) => s.selection)
  const setSelection = useApp((s) => s.setSelection)
  const removeSlides = useApp((s) => s.removeSlides)
  const restoreSlides = useApp((s) => s.restoreSlides)
  const fromHistory = useApp((s) => s.fromHistory)
  const dupCount = all.filter((s) => s.duplicateOf).length

  // Local slider value for smooth dragging; re-segment (fast) after a short pause.
  const [local, setLocal] = useState(sensitivity)
  useEffect(() => setLocal(sensitivity), [sensitivity])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const change = (v: number) => {
    setLocal(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void setSensitivity(v), 140)
  }
  const preset = presetFor(local)
  const disabled = fromHistory

  return (
    <div className="glass sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 flex flex-col gap-3 rounded-2xl p-3 sm:p-4 lg:flex-row lg:items-center lg:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <Segmented<PresetKey>
          label="Detection preset"
          value={preset}
          onChange={(k) => change(PRESETS[k].value)}
          options={(Object.keys(PRESETS) as PresetKey[]).map((k) => ({ value: k, label: PRESETS[k].label, hint: PRESETS[k].hint }))}
          className="w-full sm:w-auto [&_button]:px-2.5 sm:[&_button]:px-3"
        />
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <span className="shrink-0 text-xs text-muted">Sensitivity</span>
          <Slider
            label="Detection sensitivity"
            min={0}
            max={1}
            step={0.01}
            value={local}
            onChange={change}
            valueText={`${Math.round(local * 100)} percent`}
            className={disabled ? 'pointer-events-none opacity-40' : ''}
          />
          <span className="w-8 shrink-0 text-right font-mono text-xs tabular text-subtle">{Math.round(local * 100)}</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Switch checked={showDuplicates} onChange={setShowDuplicates} label={`Show duplicates${dupCount ? ` (${dupCount})` : ''}`} />
        <Switch
          checked={smartCrop}
          onChange={(v) => {
            if (disabled) return toast({ kind: 'info', title: 'Re-open the video to change cropping' })
            void setSmartCrop(v)
          }}
          label="Smart crop"
        />
      </div>
      <AnimatePresence>
        {selection.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-2 overflow-hidden border-t border-line pt-3 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0"
          >
            <span className="whitespace-nowrap text-sm font-medium tabular">{selection.length} selected</span>
            <Button size="sm" variant="ghost" icon={<Trash2 />} onClick={() => {
              const ids = [...selection]
              removeSlides(ids)
              toast({ kind: 'info', title: `Removed ${ids.length} slides`, action: { label: 'Undo', run: () => restoreSlides(ids) } }, 6000)
            }}>
              Remove
            </Button>
            <Button size="sm" variant="ghost" icon={<X />} onClick={() => setSelection([])} aria-label="Clear selection" />
          </motion.div>
        )}
      </AnimatePresence>
      {selection.length === 0 && visible.length > 0 && (
        <Button size="sm" variant="ghost" icon={<Square />} onClick={() => setSelection(visible.map((s) => s.id))} aria-keyshortcuts="Control+A" className="hidden lg:inline-flex">
          Select all
        </Button>
      )}
      {selection.length > 0 && selection.length < visible.length && (
        <Button size="sm" variant="ghost" icon={<CheckSquare />} onClick={() => setSelection(visible.map((s) => s.id))} className="hidden lg:inline-flex">
          All
        </Button>
      )}
    </div>
  )
}
