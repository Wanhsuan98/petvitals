import { describe, expect, it } from 'vitest'

import {
  formatPrescriptionPeriod,
  getPrescriptionStatus,
  groupPrescriptions
} from './prescriptions'
import { PrescriptionWriteSchema, type Prescription } from './schemas'

const TODAY = '2026-12-04'

function makeItem(id: number, overrides: Partial<Prescription> = {}): Prescription {
  return {
    id: `00000000-0000-4000-b000-${String(id).padStart(12, '0')}`,
    petId: '00000000-0000-4000-8000-000000000002',
    name: `項目${id}`,
    kind: 'MEDICATION',
    ...overrides
  }
}

describe('getPrescriptionStatus', () => {
  it('treats missing dates as open-ended', () => {
    expect(getPrescriptionStatus({}, TODAY)).toBe('ACTIVE')
  })

  it('counts the stop date itself as still in use', () => {
    expect(getPrescriptionStatus({ endDate: TODAY }, TODAY)).toBe('ACTIVE')
    expect(getPrescriptionStatus({ endDate: '2026-12-03' }, TODAY)).toBe('STOPPED')
  })

  it('marks future starts as upcoming and same-day starts as active', () => {
    expect(getPrescriptionStatus({ startDate: '2026-12-05' }, TODAY)).toBe('UPCOMING')
    expect(getPrescriptionStatus({ startDate: TODAY }, TODAY)).toBe('ACTIVE')
  })
})

describe('groupPrescriptions', () => {
  it('splits by status and orders each group', () => {
    const items = [
      makeItem(1, { startDate: '2026-11-01' }),
      makeItem(2),
      makeItem(3, { endDate: '2026-10-01' }),
      makeItem(4, { endDate: '2026-11-30' }),
      makeItem(5, { startDate: '2026-12-10' })
    ]
    const groups = groupPrescriptions(items, TODAY)
    // 沒填開始日期的排在最前面
    expect(groups.active.map((item) => item.name)).toEqual(['項目2', '項目1'])
    expect(groups.upcoming.map((item) => item.name)).toEqual(['項目5'])
    // 最近停用的在前
    expect(groups.stopped.map((item) => item.name)).toEqual(['項目4', '項目3'])
  })
})

describe('formatPrescriptionPeriod', () => {
  it('describes whichever dates are known', () => {
    expect(formatPrescriptionPeriod({ startDate: '2026-11-01', endDate: '2026-12-01' })).toBe(
      '2026-11-01 ～ 2026-12-01'
    )
    expect(formatPrescriptionPeriod({ startDate: '2026-11-01' })).toBe('2026-11-01 起')
    expect(formatPrescriptionPeriod({ endDate: '2026-12-01' })).toBe('～ 2026-12-01')
    expect(formatPrescriptionPeriod({})).toBe('')
  })
})

describe('PrescriptionWriteSchema', () => {
  it('requires a name and trims text', () => {
    expect(PrescriptionWriteSchema.safeParse({ name: '   ' }).success).toBe(false)
    const parsed = PrescriptionWriteSchema.parse({ name: ' 降磷劑 ', dosage: ' 每天 2 次 ' })
    expect(parsed).toMatchObject({ name: '降磷劑', dosage: '每天 2 次', kind: 'MEDICATION' })
  })

  it('rejects a stop date before the start date, on the stop date field', () => {
    const result = PrescriptionWriteSchema.safeParse({
      name: '降磷劑',
      startDate: '2026-12-02',
      endDate: '2026-12-01'
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['endDate'])
    expect(
      PrescriptionWriteSchema.safeParse({
        name: '降磷劑',
        startDate: '2026-12-01',
        endDate: '2026-12-01'
      }).success
    ).toBe(true)
  })

  it('allows future dates and rejects impossible ones', () => {
    expect(PrescriptionWriteSchema.safeParse({ name: 'a', startDate: '2027-01-10' }).success).toBe(
      true
    )
    expect(PrescriptionWriteSchema.safeParse({ name: 'a', endDate: '2026-02-30' }).success).toBe(
      false
    )
  })

  it('enforces the same length limits as the database', () => {
    expect(PrescriptionWriteSchema.safeParse({ name: '藥'.repeat(41) }).success).toBe(false)
    expect(PrescriptionWriteSchema.safeParse({ name: 'a', dosage: '次'.repeat(61) }).success).toBe(
      false
    )
    expect(PrescriptionWriteSchema.safeParse({ name: 'a', notes: '註'.repeat(201) }).success).toBe(
      false
    )
  })
})
