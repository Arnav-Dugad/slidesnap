import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE, PHOTO_TEMPLATE, expandTemplate, templateFor } from '../filename'

const ctx = { name: 'holiday.mp4', index: 3, total: 40, start: 10, end: 14, t: 12, width: 958, height: 679 }

describe('file name templates', () => {
  it('names photos by date taken and title', () => {
    expect(expandTemplate(PHOTO_TEMPLATE, { ...ctx, taken: '2010-10-11', title: 'Baby on the sofa' })).toBe('2010-10-11_Baby on the sofa_03')
  })

  it('leaves no stray separators when the date is unknown', () => {
    expect(expandTemplate(PHOTO_TEMPLATE, { ...ctx, taken: '', title: 'Beach day' })).toBe('Beach day_03')
    expect(expandTemplate('{name}_{taken}_{index}', { ...ctx, taken: '' })).toBe('holiday_03')
  })

  it('strips characters Windows does not allow', () => {
    expect(expandTemplate('{title}', { ...ctx, title: 'Cake: "best" day?' })).toBe('Cake- -best- day-')
  })

  it('names described photos by date and title unless the user chose a template', () => {
    expect(templateFor(DEFAULT_TEMPLATE, true)).toBe(PHOTO_TEMPLATE)
    expect(templateFor(DEFAULT_TEMPLATE, false)).toBe(DEFAULT_TEMPLATE)
    expect(templateFor('{name}-{index}', true)).toBe('{name}-{index}')
  })
})
