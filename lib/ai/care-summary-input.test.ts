import { format, parseISO, subDays } from 'date-fns'
import { describe, expect, it } from 'vitest'

import type { BloodTest, CatProfile, DailyCareLog, Prescription } from '@/lib/schemas'

import {
  buildCareSummaryInput,
  buildTrendMetric,
  CareSummaryInputSchema,
  hasEnoughDataForSummary,
  type CareSummaryInputSource
} from './care-summary-input'

const TODAY = '2026-12-04'
const PET_ID = '00000000-0000-4000-8000-000000000002'
const catProfile: CatProfile = {
  id: PET_ID,
  ownerId: '00000000-0000-4000-8000-000000000001',
  name: '小橘',
  birthYear: 2019,
  targetWeightKg: 4.2,
  irisStage: 'STAGE_2',
  dailyFluidTargetMl: 200,
  subQFluidPrescribedMl: 100,
  subQFluidFrequencyPerDay: 1
}

function daysAgo(days: number): string {
  return format(subDays(parseISO(TODAY), days), 'yyyy-MM-dd')
}

function makeLog(daysBefore: number, overrides: Partial<DailyCareLog> = {}): DailyCareLog {
  const date = daysAgo(daysBefore)
  return {
    petId: PET_ID,
    recordedAt: `${date}T01:00:00.000Z`,
    date,
    subQFluidMl: 100,
    waterIntakeMl: 150,
    appetiteLevel: 'NORMAL',
    vomitCount: 0,
    notes: '請打給王小明 0912345678',
    ...overrides
  }
}

function source(overrides: Partial<CareSummaryInputSource> = {}): CareSummaryInputSource {
  return {
    catProfile,
    dailyCareLogs: [],
    bloodTests: [],
    bloodPressureReadings: [],
    urineTests: [],
    prescriptions: [],
    today: TODAY,
    ...overrides
  }
}

describe('buildTrendMetric', () => {
  it('compares the first and the latest 30 days once there are 60 days of data', () => {
    const points = [
      { date: daysAgo(100), value: 4.5 },
      { date: daysAgo(90), value: 4.5 },
      { date: daysAgo(10), value: 4.2 },
      { date: daysAgo(0), value: 4.2 }
    ]
    expect(buildTrendMetric(points, daysAgo(182), TODAY, 2)).toEqual({
      first30Avg: 4.5,
      recent30Avg: 4.2,
      changePct: -6.7
    })
  })

  it('does not compare when the data span is shorter than 60 days', () => {
    const points = [
      { date: daysAgo(40), value: 4.5 },
      { date: daysAgo(0), value: 4.2 }
    ]
    expect(buildTrendMetric(points, daysAgo(182), TODAY, 2)).toEqual({
      first30Avg: null,
      recent30Avg: 4.2,
      changePct: null
    })
  })

  it('returns null without data', () => {
    expect(buildTrendMetric([], daysAgo(182), TODAY, 0)).toBeNull()
  })
})

describe('buildCareSummaryInput', () => {
  it('only sends numbers and dates: no name, notes, hospital or medication names', () => {
    const bloodTest: BloodTest = {
      id: '00000000-0000-4000-8000-000000000010',
      petId: PET_ID,
      testDate: daysAgo(20),
      hospitalName: '台大動物醫院',
      notes: '醫師說要注意',
      results: [
        {
          analyte: 'PHOS',
          value: 5.4,
          referenceRangeText: '3.1-7.5',
          instrument: 'Catalyst One',
          source: 'MANUAL'
        },
        { analyte: 'SDMA', rawValueText: '<10', source: 'MANUAL' }
      ]
    }
    const prescription: Prescription = {
      id: '00000000-0000-4000-b000-000000000001',
      petId: PET_ID,
      name: '某某降磷劑',
      kind: 'MEDICATION',
      dosage: '1/4 顆',
      notes: '王醫師開的',
      startDate: daysAgo(30)
    }
    const { input, codeMap } = buildCareSummaryInput(
      source({
        dailyCareLogs: [makeLog(1)],
        bloodTests: [bloodTest],
        prescriptions: [prescription]
      })
    )
    const json = JSON.stringify(input)
    for (const secret of [
      '小橘',
      '2019',
      '王小明',
      '0912345678',
      '台大',
      '醫師說',
      'Catalyst',
      '3.1-7.5',
      '某某降磷劑',
      '1/4 顆',
      '王醫師',
      '<10'
    ]) {
      expect(json).not.toContain(secret)
    }
    expect(input.bloodTests).toEqual([
      { testDate: daysAgo(20), results: [{ analyte: 'PHOS', value: 5.4 }] }
    ])
    expect(input.analytes).toEqual({ PHOS: { name: 'Phosphorus 血磷', unit: 'mg/dL' } })
    expect(input.medications).toEqual([
      { code: '[藥物A]', kind: 'MEDICATION', startDate: daysAgo(30), endDate: null }
    ])
    // 名稱只留在伺服器，用來換回
    expect(codeMap).toEqual({ '[藥物A]': '某某降磷劑' })
  })

  it('rejects extra fields so identifiers cannot slip in', () => {
    const { input } = buildCareSummaryInput(source({ dailyCareLogs: [makeLog(1)] }))
    expect(() => CareSummaryInputSchema.parse({ ...input, name: '小橘' })).toThrow()
  })

  it('codes medications per kind and skips upcoming or long-stopped ones', () => {
    const base = { petId: PET_ID }
    const { input } = buildCareSummaryInput(
      source({
        dailyCareLogs: [makeLog(1)],
        prescriptions: [
          { ...base, id: 'a', name: 'B 藥', kind: 'MEDICATION', startDate: daysAgo(10) },
          { ...base, id: 'b', name: 'A 藥', kind: 'MEDICATION', startDate: daysAgo(50) },
          { ...base, id: 'c', name: '飼料', kind: 'PRESCRIPTION_DIET' },
          // 尚未開始
          { ...base, id: 'd', name: '下週的藥', kind: 'MEDICATION', startDate: '2026-12-20' },
          // 期間開始前就停用
          { ...base, id: 'e', name: '舊藥', kind: 'MEDICATION', endDate: '2025-01-01' }
        ]
      })
    )
    expect(input.medications.map((item) => item.code)).toEqual([
      '[處方飼料A]',
      '[藥物A]',
      '[藥物B]'
    ])
    expect(input.medications[1].startDate).toBe(daysAgo(50))
  })

  it('counts appetite and vomit in the last 30 days against the 30 days before', () => {
    const { input } = buildCareSummaryInput(
      source({
        dailyCareLogs: [
          makeLog(1, { appetiteLevel: 'POOR', vomitCount: 2 }),
          makeLog(2, { appetiteLevel: 'POOR' }),
          makeLog(40, { appetiteLevel: 'GREAT', vomitCount: 1 })
        ]
      })
    )
    expect(input.appetite).toEqual({
      recent30: { GREAT: 0, NORMAL: 0, POOR: 2, FORCE_FEED: 0 },
      previous30: { GREAT: 1, NORMAL: 0, POOR: 0, FORCE_FEED: 0 }
    })
    expect(input.vomit).toEqual({ recent30Total: 2, previous30Total: 1 })
  })

  it('passes rule engine results and clinic blood pressure only', () => {
    const { input } = buildCareSummaryInput(
      source({
        dailyCareLogs: [makeLog(1)],
        bloodTests: [
          {
            id: '00000000-0000-4000-8000-000000000011',
            petId: PET_ID,
            testDate: daysAgo(5),
            results: [{ analyte: 'PHOS', value: 5.4, source: 'MANUAL' }]
          }
        ],
        bloodPressureReadings: [
          {
            petId: PET_ID,
            measuredAt: `${daysAgo(3)}T02:00:00.000Z`,
            date: daysAgo(3),
            systolicMmHg: 165,
            method: 'DOPPLER',
            setting: 'CLINIC',
            isTreating: false
          },
          {
            petId: PET_ID,
            measuredAt: `${daysAgo(2)}T02:00:00.000Z`,
            date: daysAgo(2),
            systolicMmHg: 130,
            method: 'DOPPLER',
            setting: 'HOME',
            isTreating: false
          }
        ]
      })
    )
    expect(input.ruleResults.phosphorus).toMatchObject({ status: 'HIGH', latestValue: 5.4 })
    expect(input.bloodPressure).toEqual({
      clinicReadings: [{ date: daysAgo(3), systolicMmHg: 165, isTreating: false }],
      homeReadingCount: 1
    })
    expect(input.ruleResults.bloodPressureSubstage).toMatchObject({ latestBand: '高血壓' })
  })
})

describe('hasEnoughDataForSummary', () => {
  it('needs 7 days of logs or a blood test in the period', () => {
    const sixDays = Array.from({ length: 6 }, (_, index) => makeLog(index))
    expect(
      hasEnoughDataForSummary(buildCareSummaryInput(source({ dailyCareLogs: sixDays })).input)
    ).toBe(false)
    expect(
      hasEnoughDataForSummary(
        buildCareSummaryInput(source({ dailyCareLogs: [...sixDays, makeLog(6)] })).input
      )
    ).toBe(true)
    expect(
      hasEnoughDataForSummary(
        buildCareSummaryInput(
          source({
            bloodTests: [
              {
                id: '00000000-0000-4000-8000-000000000012',
                petId: PET_ID,
                testDate: daysAgo(5),
                results: [{ analyte: 'CREA', value: 2.1, source: 'MANUAL' }]
              }
            ]
          })
        ).input
      )
    ).toBe(true)
  })
})
