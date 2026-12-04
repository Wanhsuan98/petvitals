import { compareBloodTestsChronologically } from '@/lib/clinical'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  type BloodTest,
  type BloodTestAnalyte,
  type BloodTestResult
} from '@/lib/schemas'

// 從一次檢驗中取出某個項目。沒有那一列就代表「未測」（ADR-011）
export function findResult(
  test: Pick<BloodTest, 'results'>,
  analyte: BloodTestAnalyte
): BloodTestResult | undefined {
  return test.results.find((result) => result.analyte === analyte)
}

// 某個項目的標準單位數值。未測、或只有原始寫法（例如「<0.2」）沒有數值時為 undefined，
// 這類結果不畫進趨勢圖、也不用於判讀
export function getResultValue(
  test: Pick<BloodTest, 'results'>,
  analyte: BloodTestAnalyte
): number | undefined {
  return findResult(test, analyte)?.value
}

export type LatestResult = { test: BloodTest; value: number }

// 判讀改為「每個項目各自取最新的一筆」（ADR-011 決策 5）：最近一次回診可能沒有驗這個項目，
// 不能假設最新一次檢驗包含所有項目。tests 可以是任何順序；「最新」的定義與
// compareBloodTestsChronologically 相同（先比檢驗日期，同一天以後建立的為準）
export function findLatestResult(
  tests: readonly BloodTest[],
  analyte: BloodTestAnalyte
): LatestResult | undefined {
  let latest: LatestResult | undefined
  for (const test of tests) {
    const value = getResultValue(test, analyte)
    if (value === undefined) continue
    if (!latest || compareBloodTestsChronologically(test, latest.test) > 0) {
      latest = { test, value }
    }
  }
  return latest
}

// 畫面上顯示的數值。沒有那一列顯示「未測」；只有原始寫法（例如「<0.2」）、
// 沒有換算成數值時，顯示原始寫法
export function formatResultValue(
  test: Pick<BloodTest, 'results'>,
  analyte: BloodTestAnalyte
): string {
  const result = findResult(test, analyte)
  if (!result) return '未測'
  return result.value !== undefined ? String(result.value) : (result.rawValueText ?? '未測')
}

// 參考區間是報告原文，單位跟著報告上的單位（rawUnit），可能和換算後的數值單位不同
// （見 docs/02-data-contract/blood-test.md）。接上單位，避免拿換算後的數值去對原單位的區間
export function formatReferenceRange(result: BloodTestResult): string | undefined {
  if (!result.referenceRangeText) return undefined
  return result.rawUnit
    ? `${result.referenceRangeText} ${result.rawUnit}`
    : result.referenceRangeText
}

// 報告上的寫法與單位，只在和數值真的不同時回傳（例如使用者把 2.5 mmol/L 換算成 10 mg/dL）。
// 比較數值而不是字串：「2.0」和 2 是同一個數；單位不分大小寫。沒有記錄報告寫法時不回傳，
// 只有單位沒有寫法的話，看不出換算前是多少
export function formatReportedRaw(
  result: BloodTestResult,
  analyte: BloodTestAnalyte
): string | undefined {
  const { value, rawValueText, rawUnit } = result
  if (value === undefined || rawValueText === undefined) return undefined
  const { unit } = BLOOD_TEST_ANALYTE_SPECS[analyte]
  const isSameValue = Number(rawValueText) === value
  const isSameUnit = rawUnit === undefined || rawUnit.trim().toLowerCase() === unit.toLowerCase()
  if (isSameValue && isSameUnit) return undefined
  return rawUnit ? `${rawValueText} ${rawUnit}` : rawValueText
}

// 數值後面接的單位：有數值時是標準單位；只有原始寫法（例如「>16」）時是報告上的單位，沒有就不接
export function resultUnit(result: BloodTestResult, analyte: BloodTestAnalyte): string {
  return result.value !== undefined
    ? BLOOD_TEST_ANALYTE_SPECS[analyte].unit
    : (result.rawUnit ?? '')
}

// 趨勢圖的一個資料點。儀器、參考區間、醫院用在點的形狀與提示框（ADR-011 決策 6）
export type AnalytePoint = {
  x: string
  y: number
  instrument?: string
  referenceRangeText?: string
  rawUnit?: string
  hospitalName?: string
}

// 趨勢圖用：依時間排序後只留有數值的點，未測的檢驗不畫成 0，也不讓線斷開
export function toAnalyteSeries(
  testsOldestFirst: readonly BloodTest[],
  analyte: BloodTestAnalyte
): AnalytePoint[] {
  return testsOldestFirst.flatMap((test) => {
    const result = findResult(test, analyte)
    if (result?.value === undefined) return []
    return [
      {
        x: test.testDate,
        y: result.value,
        ...(result.instrument && { instrument: result.instrument }),
        ...(result.referenceRangeText && { referenceRangeText: result.referenceRangeText }),
        ...(result.rawUnit && { rawUnit: result.rawUnit }),
        ...(test.hospitalName && { hospitalName: test.hospitalName })
      }
    ]
  })
}
