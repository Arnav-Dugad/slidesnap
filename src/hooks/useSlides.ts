import { useMemo } from 'react'
import { selectSlides, useApp } from '../store/app'

/** All slides (with duplicates) and the ones currently shown, memoised on the inputs that matter. */
export function useSlides() {
  const runs = useApp((s) => s.runs)
  const images = useApp((s) => s.images)
  const manual = useApp((s) => s.manual)
  const removed = useApp((s) => s.removed)
  const order = useApp((s) => s.order)
  const showDuplicates = useApp((s) => s.showDuplicates)
  return useMemo(
    () => selectSlides({ runs, images, manual, removed, order, showDuplicates }),
    [runs, images, manual, removed, order, showDuplicates],
  )
}
