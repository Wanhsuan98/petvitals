import { describe, expect, it } from 'vitest'

import {
  classifySystolic,
  classifyUpc,
  daysBetween,
  summarizeBloodPressureSubstage,
  summarizeProteinuriaSubstage,
  type BloodPressureSubstageInput
} from './iris-substage'

// 門檻與邊界取自 docs/99-reference/iris.md（IRIS Staging of CKD, Modified 2026，貓）
describe('classifySystolic', () => {
  it.each([
    [139, 'NORMOTENSIVE'],
    [140, 'PREHYPERTENSIVE'],
    [159, 'PREHYPERTENSIVE'],
    [160, 'HYPERTENSIVE'],
    [179, 'HYPERTENSIVE'],
    [180, 'SEVERELY_HYPERTENSIVE']
  ])('%i mmHg → %s', (value, substage) => {
    expect(classifySystolic(value).substage).toBe(substage)
  })
})

describe('classifyUpc', () => {
  it.each([
    [0.19, 'NON_PROTEINURIC'],
    [0.2, 'BORDERLINE'],
    [0.4, 'BORDERLINE'],
    [0.41, 'PROTEINURIC']
  ])('%f → %s', (value, substage) => {
    expect(classifyUpc(value).substage).toBe(substage)
  })
})

describe('daysBetween', () => {
  it('counts calendar days across months', () => {
    expect(daysBetween('2026-11-20', '2026-12-04')).toBe(14)
  })
})

function reading(
  date: string,
  overrides: Partial<BloodPressureSubstageInput> = {}
): BloodPressureSubstageInput {
  return {
    date,
    measuredAt: `${date}T02:00:00.000Z`,
    systolicMmHg: 150,
    setting: 'CLINIC',
    isTreating: false,
    ...overrides
  }
}

describe('summarizeBloodPressureSubstage', () => {
  it('uses only clinic readings and the latest one', () => {
    const summary = summarizeBloodPressureSubstage([
      reading('2026-11-01', { systolicMmHg: 165 }),
      reading('2026-11-20', { systolicMmHg: 150, isTreating: true }),
      reading('2026-12-01', { systolicMmHg: 120, setting: 'HOME' })
    ])
    expect(summary.latest).toMatchObject({
      date: '2026-11-20',
      systolicMmHg: 150,
      isTreating: true
    })
    expect(summary.latest?.band.substage).toBe('PREHYPERTENSIVE')
    expect(summary).toMatchObject({
      clinicCount: 2,
      homeCount: 1,
      lastIntervalDays: 19,
      hasMultipleDays: true
    })
  })

  it('does not count two readings on the same day as multiple days', () => {
    const summary = summarizeBloodPressureSubstage([
      reading('2026-12-01'),
      reading('2026-12-01', { measuredAt: '2026-12-01T06:00:00.000Z' })
    ])
    expect(summary.hasMultipleDays).toBe(false)
    expect(summary.lastIntervalDays).toBe(0)
  })

  it('has no latest value with only home readings', () => {
    const summary = summarizeBloodPressureSubstage([reading('2026-12-01', { setting: 'HOME' })])
    expect(summary.latest).toBeNull()
    expect(summary.homeCount).toBe(1)
  })
})

describe('summarizeProteinuriaSubstage', () => {
  const base = { inflammationSigns: 'NONE', isTreating: false } as const

  it('skips tests without UPC and checks the 2-week sampling interval', () => {
    const summary = summarizeProteinuriaSubstage([
      { ...base, testDate: '2026-11-01', upc: 0.3 },
      { ...base, testDate: '2026-11-20', upc: undefined },
      { ...base, testDate: '2026-11-15', upc: 0.25, inflammationSigns: 'PRESENT' }
    ])
    expect(summary.latest).toMatchObject({
      date: '2026-11-15',
      upc: 0.25,
      inflammationSigns: 'PRESENT'
    })
    expect(summary.latest?.band.substage).toBe('BORDERLINE')
    expect(summary).toMatchObject({ count: 2, lastIntervalDays: 14, meetsSampling: true })
  })

  it('does not meet the sampling advice with one test or a short interval', () => {
    expect(
      summarizeProteinuriaSubstage([{ ...base, testDate: '2026-11-01', upc: 0.1 }]).meetsSampling
    ).toBe(false)
    expect(
      summarizeProteinuriaSubstage([
        { ...base, testDate: '2026-11-01', upc: 0.1 },
        { ...base, testDate: '2026-11-10', upc: 0.1 }
      ]).meetsSampling
    ).toBe(false)
  })
})
