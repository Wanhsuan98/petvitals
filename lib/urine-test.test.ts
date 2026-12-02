import { describe, expect, it } from 'vitest'

import { UrineTestSchema, UrineTestWriteSchema } from './schemas'
import { describeUrineTest, formatUrineResults } from './urine-test'

const VALID = {
  testDate: '2026-11-20',
  usg: 1.02,
  upc: 0.15,
  sampleMethod: 'CYSTOCENTESIS',
  inflammationSigns: 'NONE',
  isTreating: false
}

function messages(input: unknown): string[] {
  const result = UrineTestWriteSchema.safeParse(input)
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

describe('UrineTestWriteSchema', () => {
  it('accepts a test with only USG or only UPC, but not with neither', () => {
    expect(UrineTestWriteSchema.safeParse({ ...VALID, upc: undefined }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, usg: undefined }).success).toBe(true)
    expect(messages({ ...VALID, usg: undefined, upc: undefined })).toEqual([
      '請至少填寫尿比重或 UPC 其中一項'
    ])
  })

  it('keeps USG within 1.000–1.100 to 3 decimals', () => {
    expect(UrineTestWriteSchema.safeParse({ ...VALID, usg: 1 }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, usg: 1.1 }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, usg: 0.999 }).success).toBe(false)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, usg: 1.101 }).success).toBe(false)
    expect(messages({ ...VALID, usg: 1.0205 })).toEqual(['最多到小數第 3 位'])
  })

  it('keeps UPC within 0–30 to 2 decimals', () => {
    expect(UrineTestWriteSchema.safeParse({ ...VALID, upc: 0 }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, upc: 30 }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, upc: -0.1 }).success).toBe(false)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, upc: 30.01 }).success).toBe(false)
    expect(messages({ ...VALID, upc: 0.125 })).toEqual(['最多到小數第 2 位'])
  })

  it('rejects test dates well in the future but allows tomorrow in UTC for other time zones', () => {
    const day = 24 * 60 * 60 * 1000
    const inTwoDays = new Date(Date.now() + 2 * day).toISOString().slice(0, 10)
    const tomorrow = new Date(Date.now() + day).toISOString().slice(0, 10)
    expect(messages({ ...VALID, testDate: inTwoDays })).toEqual(['檢驗日期不能晚於今天'])
    expect(UrineTestWriteSchema.safeParse({ ...VALID, testDate: tomorrow }).success).toBe(true)
    expect(UrineTestWriteSchema.safeParse({ ...VALID, testDate: '2026-02-30' }).success).toBe(false)
  })

  it('reads back a stored test even if its date is in the future', () => {
    expect(
      UrineTestSchema.safeParse({
        ...VALID,
        petId: '00000000-0000-4000-8000-000000000002',
        testDate: '2099-01-01'
      }).success
    ).toBe(true)
  })
})

describe('urine test labels', () => {
  it('formats results and skips unknown details', () => {
    expect(formatUrineResults({ usg: 1.02, upc: 0.15 })).toBe('USG 1.020・UPC 0.15')
    expect(formatUrineResults({ usg: undefined, upc: 0.4 })).toBe('UPC 0.4')
    expect(describeUrineTest({ sampleMethod: 'FREE_CATCH', inflammationSigns: 'UNKNOWN' })).toBe(
      '自然排尿'
    )
  })
})
