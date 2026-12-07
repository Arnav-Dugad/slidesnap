/**
 * Settle ambiguous camera date stamps using the rest of the collection.
 *
 * "11 10 2010" can be 11 October or 10 November. A camera always prints in
 * the same order, though, and other stamps in the same video often settle
 * it: "20 10 2010" can only be day-month-year. Ambiguous stamps are then read
 * in the order the unambiguous ones show. Dates set by hand are left alone.
 */
import type { Insight } from './insight'

export type StampOrder = 'DMY' | 'MDY' | 'YMD'

export interface ParsedStamp {
  /** The two numbers that could be day or month, in printed order (DMY/MDY). */
  a: number
  b: number
  year: number
  /** Order the numbers themselves prove, or null when either reading works. */
  order: StampOrder | null
}

const fullYear = (y: number) => (y < 100 ? (y < 70 ? 2000 + y : 1900 + y) : y)

/** Parse a printed stamp ("11 10 2010", "'05 3 14", "2008/07/21", "10.11.09"). */
export function parseStamp(text: string): ParsedStamp | null {
  const groups = text.match(/\d+/g)
  if (!groups || groups.length !== 3) return null
  const [g1, g2, g3] = groups
  const n = groups.map(Number)
  // Year first: a 4-digit first group, or an apostrophe year ('05 3 14).
  if (g1.length === 4 || /^\s*['’]/.test(text)) {
    const [y, m, d] = n
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { a: d, b: m, year: fullYear(y), order: 'YMD' } : null
  }
  if (g3.length !== 4 && g3.length !== 2) return null
  const [a, b] = n
  const year = fullYear(n[2])
  if (a < 1 || b < 1 || a > 31 || b > 31 || (a > 12 && b > 12)) return null
  void g2
  const order: StampOrder | null = a > 12 ? 'DMY' : b > 12 ? 'MDY' : a === b ? 'DMY' : null
  return { a, b, year, order }
}

/** The order this collection's stamps prove, when they agree clearly. */
export function collectionOrder(stamps: Iterable<string>): 'DMY' | 'MDY' | null {
  let dmy = 0
  let mdy = 0
  for (const s of stamps) {
    const p = parseStamp(s)
    if (p?.order === 'DMY' && p.a !== p.b) dmy++
    else if (p?.order === 'MDY') mdy++
  }
  if (dmy && dmy >= 4 * mdy) return 'DMY'
  if (mdy && mdy >= 4 * dmy) return 'MDY'
  return null
}

const byHand = (i: Insight) => i.date_reasoning === 'Set by hand.'

/**
 * Re-read ambiguous stamps in the collection's order. Returns only the
 * insights that change (empty when nothing does).
 */
export function harmonizeDates(insights: Record<string, Insight>): Record<string, Insight> {
  const all = Object.values(insights)
  const order = collectionOrder(all.filter((i) => i.date_source === 'stamp' && !byHand(i)).map((i) => i.date_text))
  if (!order) return {}
  const changed: Record<string, Insight> = {}
  for (const [id, i] of Object.entries(insights)) {
    if (i.date_source !== 'stamp' || byHand(i)) continue
    const p = parseStamp(i.date_text)
    if (!p || p.order) continue // unparseable, or unambiguous on its own
    const [day, month] = order === 'DMY' ? [p.a, p.b] : [p.b, p.a]
    if (i.day === day && i.month === month && i.year === p.year && i.date_confidence === 'high') continue
    changed[id] = {
      ...i,
      day,
      month,
      year: p.year,
      date_confidence: 'high',
      date_reasoning: `Stamp “${i.date_text}” read ${order === 'DMY' ? 'day-month-year' : 'month-day-year'}, like this camera’s other stamps.`,
    }
  }
  return changed
}
