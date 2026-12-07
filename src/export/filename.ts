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
  /** AI title and date taken ('' when unknown). */
  title?: string
  taken?: string
}

export const DEFAULT_TEMPLATE = '{name}_{index}_{timestamp}'
export const TOKENS = ['{name}', '{index}', '{timestamp}', '{start}', '{end}', '{width}', '{height}', '{date}', '{taken}', '{title}'] as const
/** A good template once photos have AI titles and dates. */
export const PHOTO_TEMPLATE = '{taken}_{title}_{index}'

/**
 * The template for one file: with the default template, a photo the AI has
 * described is named by its date and title; anything else keeps the default.
 * A template the user typed is used as is.
 */
export function templateFor(template: string, described: boolean): string {
  return described && (!template || template === DEFAULT_TEMPLATE) ? PHOTO_TEMPLATE : template
}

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
    taken: ctx.taken ?? '',
    title: (ctx.title ?? '').replace(/\s+/g, ' ').trim(),
  }
  const out = (template || DEFAULT_TEMPLATE)
    .replace(/\{(\w+)\}/g, (m, k: string) => map[k] ?? m)
    // An empty token must not leave "__" or a leading "_" behind.
    .replace(/([_-])[_\s-]*[_-]/g, '$1')
    .replace(/^[_\s-]+|[_\s-]+$/g, '')
  return sanitize(out)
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
