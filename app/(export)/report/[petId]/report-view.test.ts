import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { ReportPeriod } from '@/lib/report-period'
import type {
  BloodPressureReading,
  BloodTest,
  CatProfile,
  Prescription,
  UrineTest
} from '@/lib/schemas'

vi.mock('@/app/(dashboard)/care-summary-actions', () => ({ generateCareSummaryAction: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))

import { ReportView } from './report-view'

// 回診報告改版（ADR-014）。renderToStaticMarkup 相當於「還沒取得裝置時間」的首次渲染，
// 資料範圍以伺服器的台北日期計算
const SERVER_TODAY = '2026-12-03'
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

function makeBloodTest(index: number, testDate: string): BloodTest {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    petId: PET_ID,
    testDate,
    results: [
      { analyte: 'CREA', value: 2.0, source: 'MANUAL' },
      { analyte: 'PHOS', value: 4.0, source: 'MANUAL' }
    ],
    createdAt: `${testDate}T00:00:00.000Z`
  }
}

// 2026-12-01 起往回每月一筆，共 30 筆：近 1 年（2025-12-03 起）內 12 筆，近 6 個月內 6 筆
const monthlyTests = Array.from({ length: 30 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 11 - index, 1))
  return makeBloodTest(index + 1, date.toISOString().slice(0, 10))
})

function makeReading(overrides: Partial<BloodPressureReading>): BloodPressureReading {
  return {
    id: '00000000-0000-4000-9000-000000000001',
    petId: PET_ID,
    measuredAt: '2026-12-01T02:00:00.000Z',
    systolicMmHg: 165,
    method: 'DOPPLER',
    setting: 'CLINIC',
    isTreating: false,
    ...overrides
  }
}

function makeUrineTest(overrides: Partial<UrineTest>): UrineTest {
  return {
    id: '00000000-0000-4000-a000-000000000001',
    petId: PET_ID,
    testDate: '2026-11-20',
    usg: 1.02,
    upc: 0.3,
    sampleMethod: 'CYSTOCENTESIS',
    inflammationSigns: 'NONE',
    isTreating: false,
    ...overrides
  }
}

function renderReport(
  overrides: {
    bloodTests?: BloodTest[]
    bloodPressureReadings?: BloodPressureReading[]
    urineTests?: UrineTest[]
    prescriptions?: Prescription[] | null
    initialPeriod?: ReportPeriod
  } = {}
) {
  return renderToStaticMarkup(
    createElement(ReportView, {
      catProfile,
      dailyCareLogs: [],
      bloodTests: overrides.bloodTests ?? monthlyTests,
      bloodPressureReadings: overrides.bloodPressureReadings ?? [],
      urineTests: overrides.urineTests ?? [],
      prescriptions: overrides.prescriptions === undefined ? [] : overrides.prescriptions,
      careSummary: { saved: null, remaining: undefined, isStale: false },
      serverToday: SERVER_TODAY,
      initialPeriod: overrides.initialPeriod ?? '1y'
    })
  )
}

function countTableRows(html: string): number {
  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? ''
  return tbody.match(/<tr /g)?.length ?? 0
}

describe('report data range', () => {
  it('shows the latest 10 tests for one year and notes the omitted ones', () => {
    const html = renderReport()
    expect(countTableRows(html)).toBe(10)
    expect(html).toContain('較早的 2 份未列出')
    expect(html).toContain('2026-12-01')
    expect(html).not.toContain('>2026-01-01<')
    expect(html).toContain('血檢資料範圍：2025-12-03 ～ 2026-12-03（近 1 年）')
  })

  it('lists every test under "all" and starts the range at the first test', () => {
    const html = renderReport({ initialPeriod: 'all' })
    expect(countTableRows(html)).toBe(30)
    expect(html).not.toContain('未列出')
    expect(html).toContain('血檢資料範圍：2024-07-01 ～ 2026-12-03（全部）')
  })

  it('keeps short ranges whole and marks the selected range button', () => {
    const html = renderReport({ initialPeriod: '6m' })
    expect(countTableRows(html)).toBe(6)
    expect(html).not.toContain('未列出')
    expect(html).toMatch(/aria-pressed="true"[^>]*>近 6 個月</)
  })

  it('draws the kidney and phosphorus charts for the range', () => {
    const html = renderReport()
    expect(html).toContain('肌酸酐與 SDMA')
    expect(countTableRows(html)).toBeGreaterThan(0)
    expect(html.match(/<canvas/g)).toHaveLength(2)
  })

  it('explains an empty range instead of drawing empty charts', () => {
    const html = renderReport({ bloodTests: [makeBloodTest(1, '2024-01-01')], initialPeriod: '6m' })
    expect(html).toContain('近 6 個月沒有血檢紀錄')
    expect(html).not.toContain('<canvas')
  })
})

describe('report charts with partial results', () => {
  it('replaces a chart with a note when the range has no values for it', () => {
    const phosphorusOnly: BloodTest = {
      ...makeBloodTest(1, '2026-11-01'),
      results: [{ analyte: 'PHOS', value: 4.0, source: 'MANUAL' }]
    }
    const html = renderReport({ bloodTests: [phosphorusOnly] })
    expect(html).toContain('此範圍的血檢沒有肌酸酐或 SDMA 紀錄')
    expect(html).not.toContain('此範圍的血檢沒有血磷紀錄')
    expect(html.match(/<canvas/g)).toHaveLength(1)
  })

  it('draws no chart when the range only has other analytes', () => {
    const potassiumOnly: BloodTest = {
      ...makeBloodTest(1, '2026-11-01'),
      results: [{ analyte: 'K', value: 4.1, source: 'MANUAL' }]
    }
    const html = renderReport({ bloodTests: [potassiumOnly] })
    expect(html).toContain('此範圍的血檢沒有血磷紀錄')
    expect(html).not.toContain('<canvas')
    // 表格仍列出這份血檢
    expect(countTableRows(html)).toBe(1)
  })
})

describe('report substage cards', () => {
  it('shows the latest clinic blood pressure and UPC with their substage bands', () => {
    const html = renderReport({
      bloodPressureReadings: [
        makeReading({}),
        makeReading({
          id: '00000000-0000-4000-9000-000000000002',
          measuredAt: '2026-12-02T02:00:00.000Z',
          systolicMmHg: 120,
          setting: 'HOME'
        })
      ],
      urineTests: [makeUrineTest({ inflammationSigns: 'PRESENT' })]
    })
    expect(html).toContain('165 mmHg')
    expect(html).toContain('高血壓<')
    expect(html).toContain('另有在家量 1 次未列入')
    expect(html).toContain('臨界<')
    expect(html).toContain('該次尿檢有發炎或出血跡象')
    expect(html).toContain('子分期區間，僅供參考')
  })

  it('says when there are no clinic readings or UPC results', () => {
    const html = renderReport({
      bloodPressureReadings: [makeReading({ setting: 'HOME' })],
      urineTests: [makeUrineTest({ upc: undefined })]
    })
    expect(html).toContain('尚無醫院量的紀錄')
    expect(html).toContain('尚無 UPC 紀錄')
    // 兩張卡都沒有區間標籤時，不顯示標籤的說明
    expect(html).not.toContain('子分期區間，僅供參考')
  })
})

describe('report current medications', () => {
  function makePrescription(overrides: Partial<Prescription>): Prescription {
    return {
      id: '00000000-0000-4000-b000-000000000001',
      petId: PET_ID,
      name: '降磷劑',
      kind: 'MEDICATION',
      ...overrides
    }
  }

  it('lists only items in use on the report date', () => {
    const html = renderReport({
      prescriptions: [
        makePrescription({ dosage: '1/4 顆，每天 2 次', startDate: '2026-11-01' }),
        makePrescription({
          id: '00000000-0000-4000-b000-000000000002',
          name: '腎臟處方飼料',
          kind: 'PRESCRIPTION_DIET'
        }),
        makePrescription({
          id: '00000000-0000-4000-b000-000000000003',
          name: '舊的止吐藥',
          endDate: '2026-11-30'
        }),
        makePrescription({
          id: '00000000-0000-4000-b000-000000000004',
          name: '下週開始的藥',
          startDate: '2026-12-10'
        })
      ]
    })
    expect(html).toContain('目前用藥與飲食')
    expect(html).toContain('降磷劑')
    expect(html).toContain('1/4 顆，每天 2 次')
    expect(html).toContain('2026-11-01 起')
    expect(html).toContain('腎臟處方飼料')
    expect(html).toContain('（處方飼料）')
    expect(html).not.toContain('舊的止吐藥')
    expect(html).not.toContain('下週開始的藥')
  })

  it('says when nothing is in use', () => {
    expect(renderReport()).toContain('沒有記錄使用中的用藥或處方飼料')
  })

  it('flags a failed read instead of looking like no medication', () => {
    const html = renderReport({ prescriptions: null })
    expect(html).toContain('用藥清單讀取失敗')
    expect(html).not.toContain('沒有記錄使用中的用藥或處方飼料')
  })
})

describe('report layers (ADR-019)', () => {
  it('puts the owner-facing focus first and keeps it off the printout', () => {
    const html = renderReport({ bloodTests: [makeBloodTest(1, '2026-10-28')] })
    expect(html).toMatch(/<section[^>]*aria-labelledby="visit-focus-heading"[^>]*print:hidden/)
    expect(html).toContain('小橘 這次回診的重點')
    expect(html).toContain('需要留意')
    expect(html).toContain('可以問獸醫的問題')
    expect(html.indexOf('這次回診的重點')).toBeLessThan(html.indexOf('給獸醫的資料'))
  })

  it('collapses the vet data on phones only, and always prints it', () => {
    const html = renderReport()
    expect(html).toMatch(/aria-expanded="false"[^>]*aria-controls="vet-data"/)
    expect(html).toContain('展開完整資料')
    expect(html).toMatch(/id="vet-data" class="hidden[^"]*sm:block[^"]*print:block/)
  })

  it('does not print the AI summary unless the owner opts in', () => {
    const html = renderReport()
    expect(html).not.toContain('print:break-before-page')
  })
})
