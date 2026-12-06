import { useEffect, useRef, useState } from 'react'

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ogv|avi)$/i

export function isVideoFile(f: File): boolean {
  return f.type.startsWith('video/') || VIDEO_EXT.test(f.name)
}

/**
 * Accepts files from drag-and-drop anywhere on the window and from paste,
 * and provides an `open()` to trigger the file picker.
 */
export function useFileIntake(onFile: (f: File) => void, onReject: (name: string) => void, enabled = true) {
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const input = useRef<HTMLInputElement | null>(null)
  const cb = useRef({ onFile, onReject })
  cb.current = { onFile, onReject }

  useEffect(() => {
    const el = document.createElement('input')
    el.type = 'file'
    el.accept = 'video/*,.mp4,.m4v,.mov,.webm,.mkv'
    el.style.display = 'none'
    el.addEventListener('change', () => {
      const f = el.files?.[0]
      if (f) (isVideoFile(f) ? cb.current.onFile : () => cb.current.onReject(f.name))(f)
      el.value = ''
    })
    document.body.appendChild(el)
    input.current = el
    return () => el.remove()
  }, [])

  useEffect(() => {
    if (!enabled) return
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current++
      setDragging(true)
    }
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setDragging(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current = 0
      setDragging(false)
      const f = e.dataTransfer?.files?.[0]
      if (!f) return
      if (isVideoFile(f)) cb.current.onFile(f)
      else cb.current.onReject(f.name)
    }
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find(isVideoFile)
      if (f) {
        e.preventDefault()
        cb.current.onFile(f)
      }
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [enabled])

  return { dragging, open: () => input.current?.click() }
}
