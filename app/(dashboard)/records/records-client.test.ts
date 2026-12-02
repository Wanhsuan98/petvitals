import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BloodPressureReading, BloodTest, CatProfile, UrineTest } from '@/lib/schemas'

const mocks = vi.hoisted(() => ({ range: null as string | null }))

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.range === null ? '' : `range=${mocks.range}`)
}))
vi.mock('./actions', () => ({ deleteBloodTestAction: vi.fn() }))
vi.mock('./blood-pressure/actions', () => ({ deleteBloodPressureAction: vi.fn() }))
vi.mock('./urine-tests/actions', () => ({ deleteUrineTestAction: vi.fn() }))

import { RecordsClient } from './records-client'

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

function makeBloodTest(
  index: number,
  testDate: string,
  creatinine = 2.0,
  results: BloodTest['results'] = [
    { analyte: 'BUN', value: 30, source: 'MANUAL' },
    { analyte: 'CREA', value: creatinine, source: 'MANUAL' },
    { analyte: 'PHOS', value: 4.0, source: 'MANUAL' }
  ]
): BloodTest {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    petId: PET_ID,
    testDate,
    results,
    createdAt: `${testDate}T00:00:00.000Z`
  }
}

// 2026-10-28 往回每兩週一筆，共 15 筆：近 6 個月（2026-04-29 起，含當天）內 14 筆，另外 1 筆更早
const recentTests = Array.from({ length: 15 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 9, 28 - index * 14))
  return makeBloodTest(index + 1, date.toISOString().slice(0, 10))
})

function render(
  bloodTests: BloodTest[],
  bloodPressureReadings: BloodPressureReading[] = [],
  urineTests: UrineTest[] = []
) {
  return renderToStaticMarkup(
    createElement(RecordsClient, {
      catProfile,
      dailyCareLogs: [],
      bloodTests,
      bloodPressureReadings,
      urineTests,
      serverToday: '2026-10-29'
    })
  )
}

function countListItems(html: string): number {
  return html.match(/aria-label="編輯 /g)?.length ?? 0
}

beforeEach(() => {
  mocks.range = null
})

describe('records period filter', () => {
  it('defaults to the last 6 months and shows the first 10 tests with a show-more button', () => {
    const html = render(recentTests)
    expect(html).toContain('aria-pressed="true"')
    expect(html).toMatch(/aria-pressed="true"[^>]*>近 6 個月/)
    expect(html).toContain('顯示 10 / 14 筆')
    expect(countListItems(html)).toBe(10)
    expect(html).toContain('顯示更多')
  })

  it('shows every test for "all" and keeps the period on edit links', () => {
    mocks.range = 'all'
    const html = render(recentTests)
    expect(html).toContain('顯示 10 / 15 筆')
    expect(html).toContain('/edit?range=all')
    expect(html).toContain('href="/records/new?range=all"')
  })

  it('falls back to the default for an invalid range in the URL', () => {
    mocks.range = 'abc'
    expect(render(recentTests)).toContain('顯示 10 / 14 筆')
  })

  it('hides the show-more button once everything in the period is shown', () => {
    mocks.range = '3m'
    const html = render(recentTests)
    expect(countListItems(html)).toBe(7)
    expect(html).not.toContain('顯示更多')
  })

  it('offers "all" when the period has no tests but older ones exist', () => {
    const html = render([makeBloodTest(1, '2025-01-10')])
    expect(html).toContain('這段期間沒有血檢紀錄')
    expect(html).toContain('查看全部紀錄')
  })

  it('gives every chart an accessible name', () => {
    const html = render(recentTests)
    expect(html).toContain('aria-label="肌酸酐趨勢圖')
    expect(html).toContain('aria-label="血磷趨勢圖，虛線為目前分期的腎病控制目標 2.7–4.5 mg/dL')
  })

  it('keeps the stage hint on the newest test even when it is outside the period', () => {
    mocks.range = '3m'
    const html = render([makeBloodTest(1, '2026-03-01', 3.5)])
    expect(html).toContain('這段期間沒有血檢紀錄')
    expect(html).toContain('IRIS 第 3 期範圍')
  })

  it('uses the newest creatinine even when the newest test did not measure it', () => {
    mocks.range = 'all'
    const html = render([
      makeBloodTest(1, '2026-09-01', 3.5),
      makeBloodTest(2, '2026-10-01', 0, [{ analyte: 'PHOS', value: 4.0, source: 'MANUAL' }])
    ])
    expect(html).toContain('肌酸酐 3.5 mg/dL（2026-09-01）')
    expect(html).toContain('IRIS 第 3 期範圍')
  })

  it('names the kidney chart after the lines it actually draws', () => {
    const html = render([
      makeBloodTest(1, '2026-10-01', 0, [{ analyte: 'SDMA', value: 20, source: 'MANUAL' }])
    ])
    expect(html).toContain('aria-label="SDMA趨勢圖')
    expect(html).not.toContain('aria-label="肌酸酐')
  })

  it('shows unmeasured kidney markers as 未測 and skips the phosphorus badge', () => {
    const html = render([
      makeBloodTest(1, '2026-10-01', 0, [{ analyte: 'CREA', value: 2.0, source: 'MANUAL' }])
    ])
    expect(html).toContain('BUN 未測・Creatinine 2・血磷 未測')
    expect(html).toContain('這次沒有驗血磷')
    expect(html).toContain('這段期間沒有驗血磷')
  })
})

function makeReading(
  index: number,
  measuredAt: string,
  overrides: Partial<BloodPressureReading> = {}
): BloodPressureReading {
  return {
    id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
    petId: PET_ID,
    measuredAt,
    systolicMmHg: 152,
    method: 'DOPPLER',
    setting: 'CLINIC',
    isTreating: false,
    ...overrides
  }
}

describe('blood pressure section', () => {
  it('invites the first reading when there is none', () => {
    const html = render([])
    expect(html).toContain('尚無血壓紀錄')
    expect(html).toContain('href="/records/blood-pressure/new?range=6m"')
  })

  it('lists readings in the period with the treating note and keeps the period on edit links', () => {
    const html = render(
      [],
      [
        makeReading(1, '2026-10-20T02:00:00.000Z', {
          readingCount: 5,
          isTreating: true,
          notes: '有點緊張'
        }),
        makeReading(2, '2026-01-10T02:00:00.000Z', { systolicMmHg: 140 })
      ]
    )
    expect(html).toContain('152 mmHg')
    expect(html).toContain('治療中')
    expect(html).toContain('平均 5 次・都卜勒・在醫院量・有點緊張')
    expect(html).toContain(
      'href="/records/blood-pressure/00000000-0000-4000-9000-000000000001/edit?range=6m"'
    )
    // 近 6 個月以外的紀錄不顯示
    expect(html).not.toContain('140 mmHg')
  })

  it('uses the Taipei date before the device time is known, so late-night readings do not shift a day', () => {
    // UTC 10/19 16:30 是台北 10/20 00:30
    const html = render([], [makeReading(1, '2026-10-19T16:30:00.000Z')])
    expect(html).toContain('2026-10-20')
    expect(html).not.toContain('2026-10-19')
  })

  it('offers to show every reading when the period has none', () => {
    const html = render([], [makeReading(1, '2026-01-10T02:00:00.000Z')])
    expect(html).toContain('這段期間沒有血壓紀錄')
    expect(html.match(/查看全部紀錄/g)).toHaveLength(1)
  })

  it('titles the page as health records, not only blood tests', () => {
    expect(render([])).toContain('>健康紀錄</h1>')
  })
})

function makeUrineTest(
  index: number,
  testDate: string,
  overrides: Partial<UrineTest> = {}
): UrineTest {
  return {
    id: `00000000-0000-4000-a000-${String(index).padStart(12, '0')}`,
    petId: PET_ID,
    testDate,
    usg: 1.02,
    upc: 0.15,
    sampleMethod: 'CYSTOCENTESIS',
    inflammationSigns: 'NONE',
    isTreating: false,
    ...overrides
  }
}

describe('urine test section', () => {
  it('invites the first test when there is none', () => {
    const html = render([])
    expect(html).toContain('尚無尿檢紀錄')
    expect(html).toContain('href="/records/urine-tests/new?range=6m"')
  })

  it('lists tests in the period with USG to 3 decimals, the treating note and the details', () => {
    const html = render(
      [],
      [],
      [
        makeUrineTest(1, '2026-10-20', {
          isTreating: true,
          hospitalName: '安家',
          inflammationSigns: 'PRESENT',
          notes: '沉渣有紅血球'
        }),
        makeUrineTest(2, '2026-01-10', { usg: 1.035, upc: undefined })
      ]
    )
    expect(html).toContain('USG 1.020・UPC 0.15')
    expect(html).toContain('治療中')
    expect(html).toContain('膀胱穿刺・有發炎或出血跡象・沉渣有紅血球')
    expect(html).toContain(
      'href="/records/urine-tests/00000000-0000-4000-a000-000000000001/edit?range=6m"'
    )
    // 近 6 個月以外的紀錄不顯示
    expect(html).not.toContain('USG 1.035')
  })

  it('offers to show every test when the period has none', () => {
    const html = render([], [], [makeUrineTest(1, '2026-01-10')])
    expect(html).toContain('這段期間沒有尿檢紀錄')
    expect(html.match(/查看全部紀錄/g)).toHaveLength(1)
  })
})
