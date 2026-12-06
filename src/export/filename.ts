import { stripExtension, timeStamp } from '../lib/format'

export interface NameContext {
  name: string
  index: number
  total: number
  start: number
  end: number
  t: number
  width: number
  height: number
}

export const DEFAULT_TEMPLATE = '{name}_{index}_{timestamp}'
export const TOKENS = ['{name}', '{index}', '{timestamp}', '{start}', '{end}', '{width}', '{height}', '{date}'] as const

const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/g

export function sanitize(s: string): string {
  return s.replace(ILLEGAL, '-').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 180) || 'slide'
}

/** Expand a filename template. {index} is zero-padded to the width of the total. */
export function expandTemplate(template: string, ctx: NameContext): string {
  const pad = Math.max(2, String(ctx.total).length)
  const map: Record<string, string> = {
    name: stripExtension(ctx.name),
    index: String(ctx.index).padStart(pad, '0'),
    timestamp: timeStamp(ctx.t),
    start: timeStamp(ctx.start),
    end: timeStamp(ctx.end),
    width: String(ctx.width),
    height: String(ctx.height),
    date: new Date().toISOString().slice(0, 10),
  }
  return sanitize((template || DEFAULT_TEMPLATE).replace(/\{(\w+)\}/g, (m, k: string) => map[k] ?? m))
}

/** Make names unique within one export (a template without {index} could collide). */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((n) => {
    const c = seen.get(n) ?? 0
    seen.set(n, c + 1)
    return c ? `${n} (${c + 1})` : n
  })
}
