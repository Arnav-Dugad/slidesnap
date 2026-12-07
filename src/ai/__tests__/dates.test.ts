import { describe, expect, it } from 'vitest'
import { collectionOrder, harmonizeDates, parseStamp } from '../dates'
import { shortTitle } from '../providers'
import type { Insight } from '../insight'

const insight = (date_text: string, year: number, month: number, day: number, extra: Partial<Insight> = {}): Insight => ({
  title: 't',
  caption: 'c',
  date_text,
  year,
  month,
  day,
  date_source: 'stamp',
  date_confidence: 'medium',
  date_reasoning: 'model',
  people: 0,
  setting: '',
  occasion: '',
  tags: [],
  model: 'm',
  at: 0,
  ...extra,
})

describe('camera date stamps', () => {
  it('parses the common stamp styles', () => {
    expect(parseStamp('20 10 2010')).toMatchObject({ a: 20, b: 10, year: 2010, order: 'DMY' })
    expect(parseStamp('11 10 2010')).toMatchObject({ a: 11, b: 10, year: 2010, order: null })
    expect(parseStamp('10/25/2008')).toMatchObject({ order: 'MDY' })
    expect(parseStamp('2008/07/21')).toMatchObject({ a: 21, b: 7, year: 2008, order: 'YMD' })
    expect(parseStamp("'05 3 14")).toMatchObject({ a: 14, b: 3, year: 2005, order: 'YMD' })
    expect(parseStamp('10.11.09')).toMatchObject({ year: 2009, order: null })
    expect(parseStamp('no date')).toBeNull()
  })

  it('learns the camera order from unambiguous stamps', () => {
    expect(collectionOrder(['20 10 2010', '24 10 2010', '11 10 2010'])).toBe('DMY')
    expect(collectionOrder(['10 25 2008', '3 14 2009'])).toBe('MDY')
    expect(collectionOrder(['11 10 2010', '05 06 2009'])).toBeNull()
  })

  it('reads ambiguous stamps the way the rest of the collection does', () => {
    const changed = harmonizeDates({
      a: insight('20 10 2010', 2010, 10, 20),
      b: insight('11 10 2010', 2010, 11, 10), // the model guessed month-day
      c: insight('24 10 2010', 2010, 10, 24),
    })
    expect(Object.keys(changed)).toEqual(['b'])
    expect(changed.b).toMatchObject({ year: 2010, month: 10, day: 11, date_confidence: 'high' })
  })

  it('leaves dates set by hand and lone ambiguous stamps alone', () => {
    expect(harmonizeDates({ a: insight('20 10 2010', 2010, 10, 20), b: insight('11 10 2010', 2010, 11, 10, { date_reasoning: 'Set by hand.' }) })).toEqual({})
    expect(harmonizeDates({ b: insight('11 10 2010', 2010, 11, 10) })).toEqual({})
  })
})

describe('titles', () => {
  it('keeps short titles and trims sentence-long ones', () => {
    expect(shortTitle('A baby sitting on a patterned couch')).toBe('A baby sitting on a patterned couch')
    expect(shortTitle('A baby wearing a pink and white checkered hat, sitting on a red cushioned surface.')).toBe('A baby wearing a pink and white checkered')
    expect(shortTitle('Birthday cake.')).toBe('Birthday cake')
  })
})
