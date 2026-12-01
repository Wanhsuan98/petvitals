import { z } from 'zod'

import { findResult } from '@/lib/blood-test-results'
import { BLOOD_TEST_ANALYTES, type BloodTestAnalyte, type BloodTestResult } from '@/lib/schemas'

import { REPORT_CONFIRMATION_REQUIRED_MESSAGE } from './blood-test-payload'

// 血檢表單送出前的轉換與檢查。純函式，不碰 react-hook-form 與 DOM 以外的狀態，方便單元測試

// 表單上的分組與順序（ADR-011：依腎指標、電解質、其他分組，常用項目在前）
export const BLOOD_TEST_FORM_GROUPS: readonly {
  title: string
  analytes: readonly BloodTestAnalyte[]
}[] = [
  { title: '腎指標', analytes: ['BUN', 'CREA', 'SDMA', 'PHOS'] },
  { title: '電解質', analytes: ['K', 'NA', 'CL', 'TCA', 'ICA', 'TCO2', 'HCO3'] },
  { title: '其他', analytes: ['HCT', 'ALB'] }
]

// 一個項目在表單上的欄位。文字欄位空字串代表沒填；measuredAt 是 datetime-local 的值（裝置本地時間）
export type ResultFormFields = {
  value?: number
  rawValueText?: string
  rawUnit?: string
  referenceRangeText?: string
  instrument?: string
  measuredAt?: string
}

// instrument、measuredAt 是表單上方「整次填一次」的值，項目自己的欄位空白時套用
export type ResultsFormValues = {
  instrument?: string
  measuredAt?: string
  results: Partial<Record<BloodTestAnalyte, ResultFormFields>>
}

// 每個項目的「報告原始資料」欄位（數值以外的部分），在面板裡編輯
export const RESULT_DETAIL_FIELDS = [
  'rawValueText',
  'rawUnit',
  'referenceRangeText',
  'instrument',
  'measuredAt'
] as const
export type ResultDetailField = (typeof RESULT_DETAIL_FIELDS)[number]
export type ResultDetails = Record<ResultDetailField, string>

// 文字欄位的長度上限與資料契約相同（docs/02-data-contract/blood-test.md）
export function detailTextSchema(max: number) {
  return z.string().trim().max(max, `最多 ${max} 個字`)
}

export const localDateTimeSchema = z
  .string()
  .refine((text) => text === '' || isLocalDateTimeInput(text), '請輸入正確的日期與時間')

export const ResultDetailsSchema = z.object({
  rawValueText: detailTextSchema(30),
  rawUnit: detailTextSchema(20),
  referenceRangeText: detailTextSchema(40),
  instrument: detailTextSchema(40),
  measuredAt: localDateTimeSchema
})

// 表單卡片上的一行摘要，不打開面板也看得到填了什麼。沒有填任何原始資料時為 undefined
export function summarizeResultDetails(fields: Partial<ResultDetails>): string | undefined {
  const parts = [
    trimmed(fields.rawValueText),
    trimmed(fields.rawUnit),
    trimmed(fields.referenceRangeText) && `參考 ${trimmed(fields.referenceRangeText)}`,
    trimmed(fields.instrument),
    trimmed(fields.measuredAt)?.replace('T', ' ')
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : undefined
}

function trimmed(text: string | undefined): string | undefined {
  const value = text?.trim()
  return value ? value : undefined
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

// ISO 時間轉成 datetime-local 的值（裝置本地時間，精確到分鐘）
export function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function isLocalDateTimeInput(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) && !Number.isNaN(new Date(text).getTime())
}

// datetime-local 的值轉回 ISO。沒有時區的日期時間字串，new Date 會當成裝置本地時間解讀
function fromLocalDateTimeInput(text: string): string | undefined {
  return isLocalDateTimeInput(text) ? new Date(text).toISOString() : undefined
}

const NUMBER = String.raw`(\d+(?:\.\d+)?)`
const RANGE_PATTERN = new RegExp(String.raw`^${NUMBER}\s*[-–~～]\s*${NUMBER}$`)
const UPPER_PATTERN = new RegExp(String.raw`^[<＜≤]=?\s*${NUMBER}$`)
const LOWER_PATTERN = new RegExp(String.raw`^[>＞≥]=?\s*${NUMBER}$`)

// 從參考區間原文取出上下限，例如「3.1-7.5」「<14」「>2」。
// 看不懂的寫法（例如有文字說明）只保存原文，不猜上下限；下限大於上限也視為看不懂
export function parseReferenceRange(text: string): { low?: number; high?: number } {
  const normalized = text.trim()
  const range = RANGE_PATTERN.exec(normalized)
  if (range) {
    const low = Number(range[1])
    const high = Number(range[2])
    return low <= high ? { low, high } : {}
  }
  const upper = UPPER_PATTERN.exec(normalized)
  if (upper) return { high: Number(upper[1]) }
  const lower = LOWER_PATTERN.exec(normalized)
  if (lower) return { low: Number(lower[1]) }
  return {}
}

// 所有有驗的項目都是同一個值時，才放到上方「整次填一次」；否則上方留白、各項目各自顯示。
// 這樣編輯時不會把上方的值套到原本沒有的項目上，存回去的資料跟原本一樣
function sharedValue(values: readonly (string | undefined)[]): string | undefined {
  const [first] = values
  return first !== undefined && values.every((value) => value === first) ? first : undefined
}

// 編輯時，把既有的結果轉成表單欄位
export function toResultsFormValues(
  results: readonly BloodTestResult[]
): Required<ResultsFormValues> {
  const measuredAts = results.map((result) =>
    result.measuredAt ? toLocalDateTimeInput(result.measuredAt) : undefined
  )
  const instrument = sharedValue(results.map((result) => result.instrument))
  const measuredAt = sharedValue(measuredAts)

  const fields: Partial<Record<BloodTestAnalyte, ResultFormFields>> = {}
  for (const analyte of BLOOD_TEST_ANALYTES) {
    const index = results.findIndex((result) => result.analyte === analyte)
    const result = results[index]
    fields[analyte] = {
      value: result?.value,
      rawValueText: result?.rawValueText ?? '',
      rawUnit: result?.rawUnit ?? '',
      referenceRangeText: result?.referenceRangeText ?? '',
      instrument: instrument === undefined ? (result?.instrument ?? '') : '',
      measuredAt: measuredAt === undefined ? (measuredAts[index] ?? '') : ''
    }
  }
  return { instrument: instrument ?? '', measuredAt: measuredAt ?? '', results: fields }
}

// 有填數值或報告上的原始寫法，這個項目才算有驗
function hasResult(fields: ResultFormFields | undefined): boolean {
  return fields?.value !== undefined || trimmed(fields?.rawValueText) !== undefined
}

// 表單欄位轉成項目結果（見 docs/02-data-contract/blood-test.md 的「表單如何轉成結果」）：
// - 數值與原始寫法都空白的項目不輸出（未測）
// - 儀器、檢驗時間：項目自己有填就用自己的，否則套用上方整次填的值
// - 參考區間：保存原文，看得懂的寫法另外存上下限
// - source：AI 填入、使用者沒改過 → AI_EXTRACTED；編輯時數值沒改，沿用原本的來源；其他 → MANUAL
export function toBloodTestResults(
  form: ResultsFormValues,
  aiFilled: Partial<Record<BloodTestAnalyte, true>>,
  originalResults: readonly BloodTestResult[]
): BloodTestResult[] {
  const results: BloodTestResult[] = []

  for (const analyte of BLOOD_TEST_ANALYTES) {
    const fields = form.results[analyte]
    if (!fields || !hasResult(fields)) continue

    const original = findResult({ results: [...originalResults] }, analyte)
    const referenceRangeText = trimmed(fields.referenceRangeText)
    const reference = referenceRangeText ? parseReferenceRange(referenceRangeText) : {}
    const measuredAtInput = trimmed(fields.measuredAt) ?? trimmed(form.measuredAt)
    // datetime-local 只到分鐘，時間沒改時沿用原本的值，不讓秒數在編輯時消失
    const measuredAt =
      measuredAtInput === undefined
        ? undefined
        : original?.measuredAt && toLocalDateTimeInput(original.measuredAt) === measuredAtInput
          ? original.measuredAt
          : fromLocalDateTimeInput(measuredAtInput)
    const isUnchangedAiValue =
      original?.source === 'AI_EXTRACTED' && original.value === fields.value

    results.push({
      analyte,
      value: fields.value,
      rawValueText: trimmed(fields.rawValueText),
      rawUnit: trimmed(fields.rawUnit),
      referenceRangeText,
      referenceLow: reference.low,
      referenceHigh: reference.high,
      measuredAt,
      instrument: trimmed(fields.instrument) ?? trimmed(form.instrument),
      source: aiFilled[analyte] || isUnchangedAiValue ? 'AI_EXTRACTED' : 'MANUAL'
    })
  }

  return results
}

export const BAD_NUMBER_INPUT_MESSAGE = '請輸入有效的數字'
export const RESULTS_REQUIRED_MESSAGE = '請至少輸入一個檢驗項目'
export const INCOMPLETE_RESULT_MESSAGE = '填了原始資料，請一併輸入數值或報告上的寫法'

// 填了單位、參考區間等原始資料，卻沒有數值也沒有原始寫法的項目。
// 不擋的話這些輸入會因為「沒有結果」被默默丟掉
export function findIncompleteAnalytes(form: ResultsFormValues): BloodTestAnalyte[] {
  return BLOOD_TEST_ANALYTES.filter((analyte) => {
    const fields = form.results[analyte]
    if (!fields || hasResult(fields)) return false
    return [fields.rawUnit, fields.referenceRangeText, fields.instrument, fields.measuredAt].some(
      (text) => trimmed(text) !== undefined
    )
  })
}

// 數值欄位的 name，表單與 badInput 檢查共用
export function resultValueFieldName(analyte: BloodTestAnalyte) {
  return `results.${analyte}.value` as const
}

type InputWithValidity = { validity: { badInput: boolean } }

function hasValidity(element: unknown): element is InputWithValidity {
  if (typeof element !== 'object' || element === null || !('validity' in element)) return false
  const { validity } = element
  return typeof validity === 'object' && validity !== null && 'badInput' in validity
}

// 數字欄位填了不是數字的內容（例如「4.6-」）時，瀏覽器回傳的值是空字串，
// 表單會把它當成「沒填」而存成未測。只有 DOM 的 validity.badInput 分得出來，所以送出前另外檢查
export function findBadInputAnalytes(form: {
  elements: { namedItem(name: string): unknown }
}): BloodTestAnalyte[] {
  return BLOOD_TEST_ANALYTES.filter((analyte) => {
    const element = form.elements.namedItem(resultValueFieldName(analyte))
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
