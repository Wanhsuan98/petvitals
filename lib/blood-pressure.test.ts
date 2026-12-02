import { describe, expect, it } from 'vitest'

import { describeBloodPressureReading } from './blood-pressure'
import { BloodPressureReadingSchema, BloodPressureWriteSchema } from './schemas'

const VALID = {
  measuredAt: '2026-11-20T02:15:00.000Z',
  systolicMmHg: 152,
  method: 'DOPPLER',
  setting: 'CLINIC',
  isTreating: false
}

describe('BloodPressureWriteSchema', () => {
  it('accepts the typo guard range 50–350 mmHg and rejects values outside it', () => {
    for (const systolicMmHg of [50, 350]) {
      expect(BloodPressureWriteSchema.safeParse({ ...VALID, systolicMmHg }).success).toBe(true)
    }
    for (const systolicMmHg of [49, 351]) {
      expect(BloodPressureWriteSchema.safeParse({ ...VALID, systolicMmHg }).success).toBe(false)
    }
  })

  it('asks for a whole number because vets record the rounded average', () => {
    const result = BloodPressureWriteSchema.safeParse({ ...VALID, systolicMmHg: 152.4 })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('請四捨五入到整數')
  })

  it('rejects a measured time in the future but tolerates small clock differences', () => {
    const inOneHour = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const inOneMinute = new Date(Date.now() + 60 * 1000).toISOString()
    expect(BloodPressureWriteSchema.safeParse({ ...VALID, measuredAt: inOneHour }).success).toBe(
      false
    )
    expect(BloodPressureWriteSchema.safeParse({ ...VALID, measuredAt: inOneMinute }).success).toBe(
      true
    )
  })

  it('reads back a stored reading even if its time is in the future, so one bad row cannot break the page', () => {
    const inOneDay = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    expect(
      BloodPressureReadingSchema.safeParse({
        ...VALID,
        petId: '00000000-0000-4000-8000-000000000002',
        measuredAt: inOneDay
      }).success
    ).toBe(true)
  })

  it('defaults to an unknown method, at the clinic and not treating', () => {
    const parsed = BloodPressureWriteSchema.parse({
      measuredAt: VALID.measuredAt,
      systolicMmHg: 152
    })
    expect(parsed).toMatchObject({ method: 'UNKNOWN', setting: 'CLINIC', isTreating: false })
  })

  it('limits the reading count to 1–20 and notes to 200 characters', () => {
    expect(BloodPressureWriteSchema.safeParse({ ...VALID, readingCount: 0 }).success).toBe(false)
    expect(BloodPressureWriteSchema.safeParse({ ...VALID, readingCount: 21 }).success).toBe(false)
    expect(BloodPressureWriteSchema.safeParse({ ...VALID, notes: '字'.repeat(201) }).success).toBe(
      false
    )
  })
})

describe('describeBloodPressureReading', () => {
  it('lists the average count, method and setting, skipping what adds nothing', () => {
    expect(
      describeBloodPressureReading({ readingCount: 5, method: 'DOPPLER', setting: 'CLINIC' })
    ).toBe('平均 5 次・都卜勒・在醫院量')
    expect(
      describeBloodPressureReading({ readingCount: 1, method: 'UNKNOWN', setting: 'HOME' })
    ).toBe('在家量')
  })
})
