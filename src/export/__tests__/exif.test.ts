import { describe, expect, it } from 'vitest'
import { exifSegment } from '../exif'

/** Read tag → value pairs back out of an APP1 segment (enough to check our own output). */
function parse(seg: Uint8Array) {
  expect([...seg.subarray(0, 2)]).toEqual([0xff, 0xe1])
  expect(String.fromCharCode(...seg.subarray(4, 8))).toBe('Exif')
  const tiff = seg.subarray(10)
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  expect(v.getUint16(0, true)).toBe(0x4949)
  const out = new Map<number, string>()
  const readIfd = (off: number) => {
    const n = v.getUint16(off, true)
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12
      const tag = v.getUint16(p, true)
      const type = v.getUint16(p + 2, true)
      const count = v.getUint32(p + 4, true)
      const at = count > 4 || (type === 4 && count > 1) ? v.getUint32(p + 8, true) : p + 8
      if (tag === 0x8769) readIfd(v.getUint32(p + 8, true))
      else if (type === 2) out.set(tag, String.fromCharCode(...tiff.subarray(at, at + count - 1)))
      else if (type === 1) {
        let s = ''
        for (let k = 0; k + 1 < count - 2; k += 2) s += String.fromCharCode(tiff[at + k] | (tiff[at + k + 1] << 8))
        out.set(tag, s)
      }
    }
  }
  readIfd(v.getUint32(4, true))
  return out
}

describe('EXIF writer', () => {
  it('writes the date taken, description and Windows title/tags', () => {
    const seg = exifSegment({ date: { year: 2010, month: 10, day: 11 }, title: 'Baby on the sofa', description: 'A toddler sits on a striped sofa.', tags: ['home', 'baby'] })!
    const tags = parse(seg)
    expect(tags.get(0x9003)).toBe('2010:10:11 12:00:00') // DateTimeOriginal
    expect(tags.get(0x0132)).toBe('2010:10:11 12:00:00')
    expect(tags.get(0x010e)).toBe('A toddler sits on a striped sofa.')
    expect(tags.get(0x9c9b)).toBe('Baby on the sofa') // XPTitle
    expect(tags.get(0x9c9e)).toBe('home; baby') // XPKeywords
  })

  it('writes the 1st of the month when only year/month are known', () => {
    expect(parse(exifSegment({ date: { year: 2007, month: 0, day: 0 } })!).get(0x9003)).toBe('2007:01:01 12:00:00')
  })

  it('writes nothing when there is nothing to say', () => {
    expect(exifSegment({})).toBeNull()
  })
})
