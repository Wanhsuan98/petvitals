import {
  BLOOD_TEST_METRICS,
  METRIC_ANALYTES,
  type BloodTestMetric
} from '@/lib/ai/blood-test-extraction'
import { findResult } from '@/lib/blood-test-results'
import type { BloodTestResult } from '@/lib/schemas'

import { REPORT_CONFIRMATION_REQUIRED_MESSAGE } from './blood-test-payload'

// 血檢表單送出前的轉換與檢查。純函式，不碰 react-hook-form 與 DOM 以外的狀態，方便單元測試

// 表單欄位轉成項目結果。規則（見 docs/02-data-contract/blood-test.md 的核對狀態）：
// - 欄位有值：
//   - AI 填入、使用者沒改過 → AI_EXTRACTED
//   - 編輯時數值沒改 → 原樣沿用原本的結果（來源、報告原始資料都不變）
//   - 數值改過 → 視為手動輸入。參考區間、單位、儀器、檢驗時間屬於這份報告，照樣保留；
//     原本有數值時清掉原始寫法（使用者改數值，多半是原本抄錯，原始寫法也不可信）；
//     原本只有原始寫法（例如「<0.2」）時保留，使用者是在補上換算後的數值
// - 欄位空白：
//   - 原本只有原始寫法、沒有數值的結果，表單上沒有欄位顯示它，原樣保留，不因為編輯其他欄位就被刪掉
//   - 其他情況代表使用者清空了這一項，不輸出（未測）
// - 表單上沒有的項目（例如之後新增的電解質）原樣保留
export function toBloodTestResults(
  values: Partial<Record<BloodTestMetric, number>>,
  aiFilled: Partial<Record<BloodTestMetric, true>>,
  originalResults: readonly BloodTestResult[]
): BloodTestResult[] {
  const formAnalytes = new Set(BLOOD_TEST_METRICS.map((metric) => METRIC_ANALYTES[metric]))
  const results: BloodTestResult[] = []

  for (const metric of BLOOD_TEST_METRICS) {
    const analyte = METRIC_ANALYTES[metric]
    const original = findResult({ results: [...originalResults] }, analyte)
    const value = values[metric]

    if (value === undefined) {
      if (original && original.value === undefined) results.push(original)
      continue
    }

    if (aiFilled[metric]) results.push({ analyte, value, source: 'AI_EXTRACTED' })
    else if (!original) results.push({ analyte, value, source: 'MANUAL' })
    else if (original.value === value) results.push(original)
    else {
      results.push({
        ...original,
        value,
        rawValueText: original.value === undefined ? original.rawValueText : undefined,
        source: 'MANUAL'
      })
    }
  }

  return [...results, ...originalResults.filter((result) => !formAnalytes.has(result.analyte))]
}

export const BAD_NUMBER_INPUT_MESSAGE = '請輸入有效的數字'
export const RESULTS_REQUIRED_MESSAGE = '請至少輸入一個檢驗項目'

type InputWithValidity = { validity: { badInput: boolean } }

function hasValidity(element: unknown): element is InputWithValidity {
  if (typeof element !== 'object' || element === null || !('validity' in element)) return false
  const { validity } = element
  return typeof validity === 'object' && validity !== null && 'badInput' in validity
}

// 數字欄位填了不是數字的內容（例如「4.6-」）時，瀏覽器回傳的值是空字串，
// 表單會把它當成「沒填」而存成未測。只有 DOM 的 validity.badInput 分得出來，所以送出前另外檢查
export function findBadInputMetrics(form: {
  elements: { namedItem(name: string): unknown }
}): BloodTestMetric[] {
  return BLOOD_TEST_METRICS.filter((metric) => {
    const element = form.elements.namedItem(metric)
    return hasValidity(element) && element.validity.badInput
  })
}

export type SaveBlocker = { field: 'root' | 'hasConfirmedReport'; message: string }

// 欄位格式都正確之後，整份表單能不能儲存
export function findSaveBlockers(input: {
  resultCount: number
  hasAiFilledValues: boolean
  hasConfirmedReport: boolean
}): SaveBlocker[] {
  const blockers: SaveBlocker[] = []
  if (input.resultCount === 0) blockers.push({ field: 'root', message: RESULTS_REQUIRED_MESSAGE })
  if (input.hasAiFilledValues && !input.hasConfirmedReport) {
    blockers.push({ field: 'hasConfirmedReport', message: REPORT_CONFIRMATION_REQUIRED_MESSAGE })
  }
  return blockers
}
