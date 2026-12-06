import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AnimatePresence, motion } from 'framer-motion'
import { ImageOff } from 'lucide-react'
import { useRef } from 'react'
import { copySlide, downloadSingle } from '../../export/actions'
import { useApp, type Slide } from '../../store/app'
import { useExportSettings } from '../../store/exportSettings'
import { toast, useUi } from '../../store/ui'
import { SlideCard } from './SlideCard'

function Sortable(props: { slide: Slide; index: number; selected: boolean; selecting: boolean; onToggle: (id: string, e: React.MouseEvent | React.KeyboardEvent) => void }) {
  const { slide } = props
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: slide.id })
  // Pointer/touch drag anywhere on the card; keyboard reordering only from the
  // grip button, so the card itself isn't a button wrapping other buttons.
  const { onKeyDown, ...pointer } = (listeners ?? {}) as Record<string, (e: unknown) => void>
  const meta = useApp((s) => s.meta)
  const removeSlides = useApp((s) => s.removeSlides)
  const restoreSlides = useApp((s) => s.restoreSlides)
  const setLightbox = useUi((s) => s.setLightbox)
  return (
    <SlideCard
      ref={setNodeRef}
      slide={slide}
      index={props.index}
      selected={props.selected}
      selecting={props.selecting}
      dragging={isDragging}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...pointer}
      handleProps={{ ...attributes, onKeyDown, ref: setActivatorNodeRef }}
      onOpen={() => setLightbox(slide.id)}
      onToggle={(e) => props.onToggle(slide.id, e)}
      onDownload={() => void downloadSingle(slide, meta?.name ?? 'video', useExportSettings.getState())}
      onCopy={() => void copySlide(slide)}
      onDelete={() => {
        removeSlides([slide.id])
        toast({ kind: 'info', title: `Removed slide ${slide.number ?? ''}`, action: { label: 'Undo', run: () => restoreSlides([slide.id]) } }, 6000)
      }}
    />
  )
}

export function Gallery({ slides }: { slides: Slide[] }) {
  const selection = useApp((s) => s.selection)
  const setSelection = useApp((s) => s.setSelection)
  const setOrder = useApp((s) => s.setOrder)
  const anchor = useRef<string | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const selected = new Set(selection)

  const toggle = (id: string, e: React.MouseEvent | React.KeyboardEvent) => {
    const ids = slides.map((s) => s.id)
    if (e.shiftKey && anchor.current && ids.includes(anchor.current)) {
      const a = ids.indexOf(anchor.current)
      const b = ids.indexOf(id)
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1)
      setSelection([...new Set([...selection, ...range])])
    } else {
      setSelection(selected.has(id) ? selection.filter((x) => x !== id) : [...selection, id])
      anchor.current = id
    }
  }

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const ids = slides.map((s) => s.id)
    const from = ids.indexOf(String(e.active.id))
    const to = ids.indexOf(String(e.over.id))
    const all = useApp.getState()
    // Keep hidden duplicates in place relative to the full list.
    const moved = arrayMove(ids, from, to)
    const hidden = (all.order ?? []).filter((id) => !ids.includes(id))
    setOrder([...moved, ...hidden])
  }

  const label = (id: string | number) => {
    const s = slides.find((x) => x.id === String(id))
    return s?.number ? `Slide ${s.number}` : 'Slide'
  }
  const pos = (id: string | number) => slides.findIndex((x) => x.id === String(id)) + 1

  if (!slides.length)
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-line-strong px-6 py-16 text-center">
        <ImageOff className="size-8 text-subtle" />
        <p className="font-medium">No slides to show</p>
        <p className="max-w-sm text-sm text-muted">Try a higher sensitivity, show duplicates, or add a slide manually from the timeline.</p>
      </div>
    )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: { draggable: 'To reorder, press Space, move with the arrow keys, then press Space again to drop or Escape to cancel.' },
        announcements: {
          onDragStart: ({ active }) => `Picked up ${label(active.id)}.`,
          onDragOver: ({ active, over }) => (over ? `${label(active.id)} is now at position ${pos(over.id)}.` : `${label(active.id)} is no longer over a position.`),
          onDragEnd: ({ active, over }) => (over ? `${label(active.id)} dropped at position ${pos(over.id)}.` : `${label(active.id)} dropped.`),
          onDragCancel: ({ active }) => `Reordering cancelled. ${label(active.id)} returned to its place.`,
        },
      }}
    >
      <SortableContext items={slides.map((s) => s.id)} strategy={rectSortingStrategy}>
        <motion.div
          layout
          role="list"
          aria-label="Extracted slides"
          className="grid gap-3 sm:gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr))]"
        >
          <AnimatePresence initial={false}>
            {slides.map((s, i) => (
              <div role="listitem" key={s.id}>
                <Sortable slide={s} index={i} selected={selected.has(s.id)} selecting={selection.length > 0} onToggle={toggle} />
              </div>
            ))}
          </AnimatePresence>
        </motion.div>
      </SortableContext>
    </DndContext>
  )
}
