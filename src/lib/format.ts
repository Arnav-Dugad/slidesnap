export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const v = bytes / 1024 ** i
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

/** 75.25 → "1:15.2" (or "1:02:03" for hours). */
export function formatTime(sec: number, precise = false): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const ss = precise ? s.toFixed(1).padStart(4, '0') : Math.floor(s).toString().padStart(2, '0')
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Filename-safe timestamp: 75.25 → "01m15s250". */
export function timeStamp(sec: number): string {
  const total = Math.max(0, Math.round(sec * 1000))
  const h = Math.floor(total / 3_600_000)
  const m = Math.floor((total % 3_600_000) / 60_000)
  const s = Math.floor((total % 60_000) / 1000)
  const ms = total % 1000
  const core = `${m.toString().padStart(2, '0')}m${s.toString().padStart(2, '0')}s${ms.toString().padStart(3, '0')}`
  return h > 0 ? `${h}h${core}` : core
}

export function formatDuration(sec: number): string {
  if (sec < 1) return `${Math.round(sec * 1000)}ms`
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`
  return formatTime(sec)
}

export function formatEta(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—'
  if (sec < 60) return `${Math.ceil(sec)}s left`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}m ${s.toString().padStart(2, '0')}s left`
}

export function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

export function codecName(codec: string | null | undefined): string {
  if (!codec) return 'Unknown'
  const c = codec.toLowerCase()
  if (c.startsWith('avc')) return 'H.264'
  if (c.startsWith('hvc') || c.startsWith('hev')) return 'HEVC'
  if (c.startsWith('vp09') || c === 'vp9') return 'VP9'
  if (c.startsWith('vp08') || c === 'vp8') return 'VP8'
  if (c.startsWith('av01')) return 'AV1'
  if (c.startsWith('mp4v')) return 'MPEG-4'
  return codec
}

export function resolutionLabel(w: number, h: number): string {
  const p = Math.min(w, h)
  const tag = p >= 2160 ? '4K' : p >= 1440 ? '1440p' : p >= 1080 ? '1080p' : p >= 720 ? '720p' : `${p}p`
  return `${w}×${h} · ${tag}`
}
