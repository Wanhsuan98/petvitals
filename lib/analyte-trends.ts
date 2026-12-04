import { getResultValue } from '@/lib/blood-test-results'
import { compareBloodTestsChronologically } from '@/lib/clinical'
import { BLOOD_TEST_ANALYTE_SPECS, type BloodTest, type BloodTestAnalyte } from '@/lib/schemas'

// 「其他血檢項目」趨勢圖（ADR-017）：腎指標圖（肌酸酐、SDMA）、血磷圖以外的項目，一張圖用選單切換。
// 順序同血檢表單的分組：BUN、HCT 在前，電解質在後
export const OTHER_TREND_ANALYTES = [
  'BUN',
  'HCT',
  'K',
  'TCA',
  'ICA',
  'ALB',
  'NA',
  'CL',
  'TCO2',
  'HCO3'
] as const satisfies readonly BloodTestAnalyte[]

export type OtherTrendAnalyte = (typeof OTHER_TREND_ANALYTES)[number]

export function isOtherTrendAnalyte(value: unknown): value is OtherTrendAnalyte {
  return typeof value === 'string' && (OTHER_TREND_ANALYTES as readonly string[]).includes(value)
}

// 選單只列出「曾經有數值」的項目（不限時間範圍）：換時間範圍時選單內容不會跟著跳動，
// 選到的項目在這段期間沒有資料時，畫面另外說明
export function listRecordedAnalytes(tests: readonly BloodTest[]): OtherTrendAnalyte[] {
  return OTHER_TREND_ANALYTES.filter((analyte) =>
    tests.some((test) => getResultValue(test, analyte) !== undefined)
  )
}

// 網址上的 ?item= 只接受有紀錄的項目；沒帶、不合法或沒有紀錄時選第一個有紀錄的項目
export function resolveSelectedAnalyte(
  value: string | null | undefined,
  recorded: readonly OtherTrendAnalyte[]
): OtherTrendAnalyte | null {
  const match = recorded.find((analyte) => analyte === value)
  return match ?? recorded[0] ?? null
}

// 紀錄摘要的卡片：最近一次有驗其他項目的檢驗，列出前幾項的數值（例如「K 4.1・HCT 28・TCO₂ 18」）
export const OTHER_ANALYTE_PREVIEW_LIMIT = 3

export interface OtherAnalytesSummary {
  testDate: string
  preview: string
  // 那次檢驗共驗了幾個其他項目
  count: number
}

export function summarizeOtherAnalytes(tests: readonly BloodTest[]): OtherAnalytesSummary | null {
  let latest: { test: BloodTest; analytes: OtherTrendAnalyte[] } | null = null
  for (const test of tests) {
    const analytes = OTHER_TREND_ANALYTES.filter(
      (analyte) => getResultValue(test, analyte) !== undefined
    )
    if (analytes.length === 0) continue
    if (!latest || compareBloodTestsChronologically(test, latest.test) > 0) {
      latest = { test, analytes }
    }
  }
  if (!latest) return null
  const { test, analytes } = latest
  return {
    testDate: test.testDate,
    preview: analytes
      .slice(0, OTHER_ANALYTE_PREVIEW_LIMIT)
      .map(
        (analyte) =>
          `${BLOOD_TEST_ANALYTE_SPECS[analyte].shortLabel} ${getResultValue(test, analyte)}`
      )
      .join('・'),
    count: analytes.length
  }
}
