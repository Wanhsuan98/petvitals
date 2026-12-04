import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  BloodPressureReading,
  BloodTest,
  CatProfile,
  DailyCareLog,
  UrineTest
} from '@/lib/schemas'

// 紀錄區各頁的伺服器渲染結果（ADR-012）。renderToStaticMarkup 相當於「還沒取得裝置時間」的首次渲染，
// 所以也用來確認伺服器渲染時的日期與篩選
const mocks = vi.hoisted(() => ({ range: null as string | null, item: null as string | null }))

vi.mock('next/navigation', () => ({
  useSearchParams: () => {
    const params = new URLSearchParams()
    if (mocks.range !== null) params.set('range', mocks.range)
    if (mocks.item !== null) params.set('item', mocks.item)
    return params
  },
  useRouter: () => ({ push: vi.fn() })
}))

import { AnalytesClient } from './analytes/analytes-client'
import { BloodPressureClient } from './blood-pressure/blood-pressure-client'
import { BloodTestsClient, groupByYear } from './blood-tests/blood-tests-client'
import { KidneyClient } from './kidney/kidney-client'
import { PhosphorusClient } from './phosphorus/phosphorus-client'
import { formatShortDate, RecordsSummary } from './records-summary'
import { UrineTestsClient } from './urine-tests/urine-tests-client'
import { WeightClient } from './weight/weight-client'

const SERVER_TODAY = '2026-10-29'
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

function renderSummary(
  overrides: {
    bloodTests?: BloodTest[]
    bloodPressureReadings?: BloodPressureReading[]
    urineTests?: UrineTest[]
    dailyCareLogs?: DailyCareLog[]
  } = {}
) {
  return renderToStaticMarkup(
    createElement(RecordsSummary, {
      catProfile,
      dailyCareLogs: overrides.dailyCareLogs ?? [],
      bloodTests: overrides.bloodTests ?? [],
      bloodPressureReadings: overrides.bloodPressureReadings ?? [],
      urineTests: overrides.urineTests ?? [],
      serverToday: SERVER_TODAY
    })
  )
}

function countMatches(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0
}

beforeEach(() => {
  mocks.range = null
  mocks.item = null
})

describe('records summary', () => {
  it('titles the page as health records and links every card to its detail page', () => {
    const html = renderSummary()
    expect(html).toContain('>健康紀錄</h1>')
    for (const href of [
      '/records/kidney',
      '/records/phosphorus',
      '/records/blood-pressure',
      '/records/urine-tests',
      '/records/weight',
      '/records/blood-tests',
      // 從紀錄摘要進新增血檢，返回與儲存後回到這裡（ADR-016）
      '/records/new?from=records'
    ]) {
      expect(html).toContain(`href="${href}"`)
    }
    expect(html).toContain('尚未記錄')
  })

  it('shows the latest values, and flags phosphorus above the control target', () => {
    const html = renderSummary({
      bloodTests: [
        makeBloodTest(1, '2026-10-28', 3.3, [
          { analyte: 'CREA', value: 3.3, source: 'MANUAL' },
          { analyte: 'PHOS', value: 5.4, source: 'MANUAL' }
        ])
      ],
      urineTests: [makeUrineTest(1, '2026-10-20')]
    })
    expect(html).toContain('>3.3</span>')
    expect(html).toContain('>5.4</span>')
    expect(html).toContain('血磷高於')
    expect(html).toContain('USG 1.020・UPC 0.15')
    expect(html).toContain('1 份・最近 10/28')
  })

  it('uses the newest creatinine for the stage hint even when the newest test did not measure it', () => {
    const html = renderSummary({
      bloodTests: [
        makeBloodTest(1, '2026-09-01', 3.5),
        makeBloodTest(2, '2026-10-01', 0, [{ analyte: 'PHOS', value: 4.0, source: 'MANUAL' }])
      ]
    })
    expect(html).toContain('肌酸酐 3.5 mg/dL（2026-09-01）')
    expect(html).toContain('IRIS 第 3 期範圍')
  })

  it('uses the Taipei date for blood pressure before the device time is known', () => {
    // UTC 10/19 16:30 是台北 10/20 00:30
    const html = renderSummary({
      bloodPressureReadings: [makeReading(1, '2026-10-19T16:30:00.000Z', { isTreating: true })]
    })
    expect(html).toContain('10/20')
    expect(html).toContain('共 1 次量測・治療中')
  })
})

describe('formatShortDate', () => {
  it('drops the year only for dates in the current year', () => {
    expect(formatShortDate('2026-03-05', '2026-10-29')).toBe('03/05')
    expect(formatShortDate('2025-12-31', '2026-10-29')).toBe('2025/12/31')
  })
})

describe('kidney detail page', () => {
  function render(tests: BloodTest[]) {
    return renderToStaticMarkup(
      createElement(KidneyClient, { bloodTests: tests, serverToday: SERVER_TODAY })
    )
  }
  const rowCount = (html: string) =>
    countMatches(html, /href="\/records\/[0-9a-f-]{36}\?from=kidney/g)

  it('defaults to the last 6 months and links each value to its report', () => {
    const html = render(recentTests)
    expect(html).toMatch(/aria-pressed="true"[^>]*>近 6 個月/)
    expect(rowCount(html)).toBe(14)
    expect(html).toContain(
      'href="/records/00000000-0000-4000-8000-000000000001?from=kidney&amp;range=6m"'
    )
    expect(html).toContain('aria-label="肌酸酐趨勢圖')
  })

  it('follows the period in the URL and falls back to the default for an invalid one', () => {
    mocks.range = '3m'
    expect(rowCount(render(recentTests))).toBe(7)
    mocks.range = 'all'
    expect(rowCount(render(recentTests))).toBe(15)
    mocks.range = 'abc'
    expect(rowCount(render(recentTests))).toBe(14)
  })

  it('names the chart after the lines it actually draws', () => {
    const html = render([
      makeBloodTest(1, '2026-10-01', 0, [{ analyte: 'SDMA', value: 20, source: 'MANUAL' }])
    ])
    expect(html).toContain('aria-label="SDMA趨勢圖')
    expect(html).not.toContain('aria-label="肌酸酐')
  })

  it('offers "all" when the period has no values but older ones exist', () => {
    const html = render([makeBloodTest(1, '2025-01-10')])
    expect(html).toContain('這段期間沒有肌酸酐或 SDMA 的紀錄')
    expect(html).toContain('查看全部紀錄')
  })
})

describe('phosphorus detail page', () => {
  function render(tests: BloodTest[]) {
    return renderToStaticMarkup(
      createElement(PhosphorusClient, {
        bloodTests: tests,
        irisStage: 'STAGE_2',
        serverToday: SERVER_TODAY
      })
    )
  }

  it('draws the control target and lists each value with its status', () => {
    const html = render(recentTests)
    expect(html).toContain('aria-label="血磷趨勢圖，虛線為目前分期的腎病控制目標 2.7–4.5 mg/dL')
    expect(html).toContain('4 mg/dL')
  })

  it('says so when no test in the period measured phosphorus', () => {
    const html = render([
      makeBloodTest(1, '2026-10-01', 0, [{ analyte: 'CREA', value: 2.0, source: 'MANUAL' }]),
      makeBloodTest(2, '2025-01-10')
    ])
    expect(html).toContain('這段期間沒有血磷的紀錄')
  })
})

describe('blood test report list', () => {
  function render(tests: BloodTest[]) {
    return renderToStaticMarkup(
      createElement(BloodTestsClient, { bloodTests: tests, irisStage: 'STAGE_2' })
    )
  }

  it('shows the first 10 reports, newest first, with a show-more button', () => {
    const html = render(recentTests)
    expect(html).toContain('共 15 份')
    expect(countMatches(html, /href="\/records\/[0-9a-f-]{36}"/g)).toBe(10)
    expect(html).toContain('顯示更多')
    expect(html.indexOf('10/28')).toBeLessThan(html.indexOf('10/14'))
  })

  it('shows unmeasured kidney markers as 未測', () => {
    const html = render([
      makeBloodTest(1, '2026-10-01', 0, [{ analyte: 'CREA', value: 2.0, source: 'MANUAL' }])
    ])
    expect(html).toContain('BUN 未測・Creatinine 2・血磷 未測')
    expect(html).not.toContain('顯示更多')
  })

  it('groups reports by year', () => {
    const groups = groupByYear([makeBloodTest(1, '2026-01-02'), makeBloodTest(2, '2025-12-30')])
    expect(groups.map((group) => group.year)).toEqual(['2026', '2025'])
  })
})

describe('blood pressure detail page', () => {
  function render(readings: BloodPressureReading[]) {
    return renderToStaticMarkup(
      createElement(BloodPressureClient, { readings, serverToday: SERVER_TODAY })
    )
  }

  it('lists readings in the period with the treating note and keeps the period on edit links', () => {
    const html = render([
      makeReading(1, '2026-10-20T02:00:00.000Z', {
        readingCount: 5,
        isTreating: true,
        notes: '有點緊張'
      }),
      makeReading(2, '2026-01-10T02:00:00.000Z', { systolicMmHg: 140 })
    ])
    expect(html).toContain('152 mmHg')
    expect(html).toContain('治療中')
    expect(html).toContain('平均 5 次・都卜勒・在醫院量・有點緊張')
    expect(html).toContain(
      'href="/records/blood-pressure/00000000-0000-4000-9000-000000000001/edit?range=6m"'
    )
    expect(html).toContain('aria-label="收縮壓趨勢圖，共 1 次量測')
    expect(html).not.toContain('140 mmHg')
  })

  it('uses the Taipei date before the device time is known', () => {
    const html = render([makeReading(1, '2026-10-19T16:30:00.000Z')])
    expect(html).toContain('2026-10-20')
    expect(html).not.toContain('2026-10-19')
  })

  it('offers "all" when the period has no readings', () => {
    const html = render([makeReading(1, '2026-01-10T02:00:00.000Z')])
    expect(html).toContain('這段期間沒有血壓紀錄')
    expect(html).toContain('查看全部紀錄')
  })
  it('shows the substage reference from clinic readings and the chart toggle with home readings', () => {
    const html = render([
      makeReading(1, '2026-10-20T02:00:00.000Z', { systolicMmHg: 165 }),
      makeReading(2, '2026-10-10T02:00:00.000Z', { systolicMmHg: 120, setting: 'HOME' })
    ])
    expect(html).toContain('IRIS 血壓子分期參考')
    expect(html).toContain('2026-10-20')
    expect(html).toMatch(/165 mmHg.*高血壓/)
    expect(html).toContain('IRIS 建議依多次量測判斷')
    expect(html).toContain('在家量的 1 次血壓不列入子分期參考')
    expect(html).toContain('只看醫院量')
  })
})

describe('urine test detail page', () => {
  function render(tests: UrineTest[]) {
    return renderToStaticMarkup(
      createElement(UrineTestsClient, { tests, serverToday: SERVER_TODAY })
    )
  }

  it('lists tests with USG to 3 decimals, the details and edit links that keep the period', () => {
    const html = render([
      makeUrineTest(1, '2026-10-20', {
        isTreating: true,
        hospitalName: '安家',
        inflammationSigns: 'PRESENT',
        notes: '沉渣有紅血球'
      }),
      makeUrineTest(2, '2026-01-10', { usg: 1.035, upc: undefined })
    ])
    expect(html).toContain('USG 1.020・UPC 0.15')
    expect(html).toContain('治療中')
    expect(html).toContain('膀胱穿刺・有發炎或出血跡象・安家・沉渣有紅血球')
    expect(html).toContain(
      'href="/records/urine-tests/00000000-0000-4000-a000-000000000001/edit?range=6m"'
    )
    expect(html).not.toContain('USG 1.035')
  })

  it('offers "all" when the period has no tests', () => {
    const html = render([makeUrineTest(1, '2026-01-10')])
    expect(html).toContain('這段期間沒有尿檢紀錄')
    expect(html).toContain('查看全部紀錄')
  })
  it('shows the proteinuria reference, a warning for inflammation and the UPC chart', () => {
    const html = render([
      makeUrineTest(1, '2026-10-20', { upc: 0.5, inflammationSigns: 'PRESENT' }),
      makeUrineTest(2, '2026-10-01', { upc: 0.3 })
    ])
    expect(html).toContain('IRIS 蛋白尿子分期參考')
    expect(html).toMatch(/0\.5<\/strong>.*蛋白尿/)
    expect(html).toContain('有發炎或出血跡象，UPC 可能偏高')
    expect(html).toContain('最近兩次相隔 19 天')
    expect(html).toContain('aria-label="UPC 趨勢圖，共 2 次檢驗')
  })
})

describe('weight detail page', () => {
  it('points to the log page when there is no care log yet', () => {
    const html = renderToStaticMarkup(
      createElement(WeightClient, { dailyCareLogs: [], serverToday: SERVER_TODAY })
    )
    expect(html).toContain('尚無照護紀錄')
  })
})

describe('records summary other analytes card', () => {
  it('previews the latest other analytes and links to the detail page', () => {
    const html = renderSummary({
      bloodTests: [
        makeBloodTest(1, '2026-10-28', 2.0, [
          { analyte: 'K', value: 4.1, source: 'MANUAL' },
          { analyte: 'TCO2', value: 18, source: 'MANUAL' }
        ])
      ]
    })
    expect(html).toContain('href="/records/analytes"')
    expect(html).toContain('K 4.1・TCO₂ 18')
  })

  it('shows what belongs there before anything is recorded', () => {
    expect(renderSummary()).toContain('BUN、HCT、電解質等，尚未記錄')
  })
})

describe('other analytes detail page', () => {
  function render(tests: BloodTest[]) {
    return renderToStaticMarkup(
      createElement(AnalytesClient, { bloodTests: tests, serverToday: SERVER_TODAY })
    )
  }
  const withOthers = [
    makeBloodTest(1, '2026-10-28', 2.0, [
      { analyte: 'CREA', value: 2.0, source: 'MANUAL' },
      { analyte: 'K', value: 4.1, source: 'MANUAL', referenceRangeText: '3.5-5.8' },
      { analyte: 'TCO2', value: 18, source: 'MANUAL' }
    ]),
    makeBloodTest(2, '2026-09-30', 2.0, [{ analyte: 'K', value: 3.8, source: 'MANUAL' }]),
    // 超過 6 個月
    makeBloodTest(3, '2026-01-10', 2.0, [{ analyte: 'K', value: 3.6, source: 'MANUAL' }])
  ]

  it('explains when nothing besides kidney markers was recorded', () => {
    const html = render([
      makeBloodTest(1, '2026-10-28', 2.0, [{ analyte: 'CREA', value: 2.0, source: 'MANUAL' }])
    ])
    expect(html).toContain('尚無 BUN、HCT、電解質等其他血檢項目的紀錄')
    expect(html).not.toContain('<canvas')
  })

  it('selects the first recorded analyte and links values back with the selection', () => {
    const html = render(withOthers)
    expect(html).toContain('K 鉀')
    expect(html).toContain('aria-label="K 鉀趨勢圖，共 2 次檢驗')
    expect(html).toContain('報告上的參考區間：3.5-5.8')
    expect(
      countMatches(html, /href="\/records\/[0-9a-f-]{36}\?from=analytes&amp;range=6m&amp;item=K"/g)
    ).toBe(2)
  })

  it('follows the selected analyte in the URL and ignores unrecorded ones', () => {
    mocks.item = 'TCO2'
    expect(render(withOthers)).toContain('aria-label="TCO₂ 總二氧化碳趨勢圖，共 1 次檢驗')
    mocks.item = 'HCT'
    expect(render(withOthers)).toContain('aria-label="K 鉀趨勢圖')
  })

  it('offers to show all when the selected analyte has no values in the period', () => {
    mocks.item = 'K'
    const html = render([withOthers[2]])
    expect(html).toContain('這段期間沒有「K 鉀」的紀錄')
    expect(html).toContain('查看全部紀錄')
  })

  it('keeps converted values and report units apart', () => {
    mocks.item = 'TCA'
    const html = render([
      makeBloodTest(1, '2026-10-20', 2.0, [
        { analyte: 'TCA', rawValueText: '>16', source: 'MANUAL' }
      ]),
      makeBloodTest(2, '2025-01-10', 2.0, [
        {
          analyte: 'TCA',
          value: 10,
          rawValueText: '2.5',
          rawUnit: 'mmol/L',
          referenceRangeText: '2.0-2.6',
          source: 'MANUAL'
        }
      ])
    ])
    // 參考區間跟著報告上的單位，並註明換算前的寫法
    expect(html).toContain('報告上的參考區間：2.0-2.6 mmol/L')
    expect(html).toContain('報告上為 2.5 mmol/L（已換算）')
    // 只有原始寫法的結果不接標準單位
    expect(html).toMatch(/&gt;16<\/span> ?<\/p>/)
    expect(html).not.toContain('&gt;16</span> mg/dL')
    // 這段期間有驗但沒有數值：不說「沒有紀錄」，清單照樣列出
    expect(html).toContain('這段期間的結果只有報告上的寫法')
    expect(html).not.toContain('這段期間沒有「Ca 總鈣」的紀錄')
    expect(html).toContain('2026-10-20')
  })
})
