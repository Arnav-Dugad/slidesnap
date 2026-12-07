/**
 * What the AI reports about one photo, and how it is asked.
 *
 * Written for a family photo collection from the 2000s to a few years ago:
 * many photos come from compact cameras that printed the date into the corner
 * ("11 10 2010" in orange digits), which is the most reliable date there is.
 */
import { z } from 'zod'

export const InsightSchema = z.object({
  title: z.string(),
  caption: z.string(),
  /** The date stamp exactly as printed on the photo ('' when there is none). */
  date_text: z.string(),
  /** 0 = unknown. */
  year: z.number().int(),
  month: z.number().int(),
  day: z.number().int(),
  date_source: z.enum(['stamp', 'estimate', 'unknown']),
  date_confidence: z.enum(['high', 'medium', 'low']),
  date_reasoning: z.string(),
  people: z.number().int(),
  setting: z.string(),
  occasion: z.string(),
  tags: z.array(z.string()),
})

export type Insight = z.infer<typeof InsightSchema> & {
  /** Which provider/model wrote it, and when. */
  model: string
  at: number
  /** The user changed the title or date by hand. */
  edited?: boolean
}

/** JSON Schema for structured output (shared by Claude and Gemini). */
export const INSIGHT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'caption', 'date_text', 'year', 'month', 'day', 'date_source', 'date_confidence', 'date_reasoning', 'people', 'setting', 'occasion', 'tags'],
  properties: {
    title: { type: 'string', description: 'Short, specific title, 3 to 7 words, no personal names.' },
    caption: { type: 'string', description: 'One or two plain sentences describing what is visible.' },
    date_text: { type: 'string', description: 'The date stamp exactly as printed on the photo, or an empty string if there is none.' },
    year: { type: 'integer', description: 'Four-digit year, or 0 if unknown.' },
    month: { type: 'integer', description: '1-12, or 0 if unknown.' },
    day: { type: 'integer', description: '1-31, or 0 if unknown.' },
    date_source: { type: 'string', enum: ['stamp', 'estimate', 'unknown'] },
    date_confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    date_reasoning: { type: 'string', description: 'One short sentence: how the date was read or estimated.' },
    people: { type: 'integer', description: 'Number of people clearly visible.' },
    setting: { type: 'string', description: 'Kind of place, e.g. "living room", "beach", "school stage".' },
    occasion: { type: 'string', description: 'Event if evident (birthday, wedding, festival, holiday), else an empty string.' },
    tags: { type: 'array', items: { type: 'string' }, description: '3 to 8 lowercase tags: place, activity, objects, season.' },
  },
} as const

const PROMPT = `You help catalogue a family's personal photo collection. The photos span the early 2000s to a few years ago, many taken on compact digital cameras and early phones. They were extracted from a slideshow video, so they can be slightly soft or compressed.

For each photo, fill in every field.

Title and caption: describe what is visible, plainly and warmly. Never name people or guess who they are, and don't guess ethnicity, religion or health. Describe people loosely ("a toddler", "two adults", "a group of children").

Date: many cameras of that era printed the date into a corner in orange or yellow digits, for example "11 10 2010", "'05 3 14" or "2008/07/21". {{images}}
- If a stamp is visible, copy it exactly into date_text, set date_source to "stamp" and interpret it. Cameras printed day-month-year, month-day-year or year-month-day. When day and month could be swapped (both 12 or less), pick the more likely order, set date_confidence to "medium" and say why in date_reasoning.
- With no stamp, estimate the year only, from the camera's image quality and aspect ratio, clothing, devices, cars and decor. Set date_source to "estimate", month and day to 0, and date_confidence to "low" or "medium". If there is nothing to go on, set date_source to "unknown" and year to 0.
- Use 0 for any unknown part of the date. Don't invent a day or month.

Tags: 3 to 8 lowercase words or short phrases.`

/**
 * The instructions, for the photo alone or with its bottom strip enlarged.
 * Local models get the photo alone: each image costs ~1,100 tokens there, and
 * Ollama's default 4K context must also hold the model's reasoning.
 */
export function systemPrompt(withStrip: boolean): string {
  return PROMPT.replace('{{images}}', withStrip ? 'You get the photo and, second, its bottom strip enlarged, where stamps usually are.' : 'Look closely at the corners for one.')
}
export const SYSTEM_PROMPT = systemPrompt(true)
export const USER_PROMPT = 'Describe this photo. The second image is its bottom strip, enlarged, to help read a date stamp.'
export const USER_PROMPT_PHOTO_ONLY = 'Describe this photo.'

/** "2010-10-11", "2010-10", "2010" or '' for display and file names. */
export function insightDate(i: Pick<Insight, 'year' | 'month' | 'day'> | null | undefined): string {
  if (!i || !i.year) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  if (!i.month) return String(i.year)
  if (!i.day) return `${i.year}-${p(i.month)}`
  return `${i.year}-${p(i.month)}-${p(i.day)}`
}
