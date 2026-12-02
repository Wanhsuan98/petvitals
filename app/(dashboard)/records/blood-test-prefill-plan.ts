import type { AnalytePrefill, BloodTestPrefill } from '@/lib/ai/blood-test-extraction'
import { BLOOD_TEST_ANALYTES, type BloodTestAnalyte } from '@/lib/schemas'

import { RESULT_DETAIL_FIELDS, type ResultDetails } from './blood-test-form-results'

// 決定 AI 辨識結果要填進表單的哪些欄位、每個項目下方顯示什麼說明。
// 純函式，不碰 react-hook-form，方便測試「只填空白欄位」這條規則
// （見 docs/02-data-contract/blood-test-extraction.md 的 Business Rules）

export type PrefillField = BloodTestAnalyte | 'testDate' | 'hospitalName'

type SharedField = 'instrument' | 'measuredAt'

type CurrentResultFields = { value?: unknown } & Partial<ResultDetails>

// 選填欄位沒填時可能根本不在 values 裡，所以全部標成可省略
export type CurrentFormValues = {
  testDate?: unknown
  hospitalName?: unknown
  // 檢驗日期預設是今天，不是空白，所以用「使用者有沒有改過」判斷能不能覆蓋
  isTestDateDirty: boolean
  instrument?: string
  measuredAt?: string
  results: Partial<Record<BloodTestAnalyte, CurrentResultFields>>
}

export type PrefillPlan = {
  testDate?: string
  hospitalName?: string
  // 表單上方「整次填一次」的儀器與檢驗時間；空字串代表清空上方（值已移到原本的項目各自的欄位）
  instrument?: string
  measuredAt?: string
  // 要填入的項目：value 只有數值可以預填時才有；details 是報告原始資料，空字串的欄位維持空白
  results: Partial<Record<BloodTestAnalyte, { value?: number; details: ResultDetails }>>
  // 清空上方時，表單上原本就有結果的項目改把上方的值填在自己的欄位，存檔結果不變
  carriedDown: Partial<Record<BloodTestAnalyte, Partial<Pick<ResultDetails, SharedField>>>>
  notes: Partial<Record<PrefillField, string>>
}

// 這三項是判讀用的核心指標，沒辨識到時提醒使用者；其他項目很多報告本來就沒有，
// 沒辨識到時不顯示說明，避免畫面上一堆「未辨識到」
const NOTE_WHEN_MISSING: readonly BloodTestAnalyte[] = ['BUN', 'CREA', 'PHOS']

export const AI_FILLED_NOTE = 'AI 辨識，請對照報告核對'
export const MISSING_NOTE = '未辨識到；報告上有這一項的話請手動輸入，沒有驗就留白'
const DETAILS_KEPT = '報告上的原始寫法已記在報告原始資料'

export function describeAnalytePrefill(prefill: AnalytePrefill): string {
  const { value, details, sourceLabel } = prefill
  switch (value.status) {
    case 'filled':
      return `${AI_FILLED_NOTE}（報告上為 ${sourceLabel ?? '未標示名稱'}，${details?.rawUnit || '未標示單位'}）`
    case 'raw_only':
      return `報告上為「${details?.rawValueText ?? ''}」，不是單純的數字，已記在報告原始資料；不會畫進趨勢圖`
    case 'missing':
      return MISSING_NOTE
    case 'no_unit':
      return `報告上沒有標示單位，請對照報告手動輸入數值；${DETAILS_KEPT}`
    case 'unit_mismatch':
      return `報告使用 ${value.unit}，請自行換算成 ${value.expectedUnit} 後填入；${DETAILS_KEPT}`
    case 'out_of_range':
      return `辨識到的數值超出合理範圍，請對照報告手動輸入；${DETAILS_KEPT}`
  }
}

// 空字串是文字欄位沒填，NaN 是 valueAsNumber 的數字欄位沒填
function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '') ||
    (typeof value === 'number' && Number.isNaN(value))
  )
}

// 數值與原始資料都沒動過的項目，才可以填入。只要使用者或前一頁填過任何一格，整個項目都不動，
// 避免把不同來源的數值與原始資料混在同一項
function isUntouched(fields: CurrentResultFields | undefined): boolean {
  if (!fields) return true
  return isBlank(fields.value) && RESULT_DETAIL_FIELDS.every((field) => isBlank(fields[field]))
}

// 儀器與檢驗時間。上方的值存檔時會套用到「自己沒填」的所有項目，所以只能放「表單上每個有結果的項目都相同」的值，
// 否則會把這張照片的儀器套到手動輸入或前一頁的項目，或把前一頁的儀器套到這張照片沒印儀器的項目
function shareCommonValue(plan: PrefillPlan, field: SharedField, current: CurrentFormValues): void {
  const filled = Object.values(plan.results)
  if (filled.length === 0) return
  const top = current[field]?.trim() ?? ''
  const existing = BLOOD_TEST_ANALYTES.filter((analyte) => !isUntouched(current.results[analyte]))

  if (top === '') {
    // 上方空著：這次填入的項目全部相同，而且原本就有結果的項目自己也填了同一個值，才放到上方
    const [first] = filled.map((result) => result.details[field])
    const canShare =
      first !== undefined &&
      first !== '' &&
      filled.every((result) => result.details[field] === first) &&
      existing.every((analyte) => current.results[analyte]?.[field]?.trim() === first)
    if (!canShare) return
    plan[field] = first
    for (const result of filled) result.details[field] = ''
    return
  }

  // 上方已經有值：這次填入的項目都有自己的值時，和上方相同的不重複填
  if (filled.every((result) => result.details[field] !== '')) {
    for (const result of filled) {
      if (result.details[field] === top) result.details[field] = ''
    }
    return
  }

  // 這次有項目沒有這個值（報告沒印），不能讓它套用上方的值：清空上方，原本的項目改填在自己的欄位
  plan[field] = ''
  for (const analyte of existing) {
    if (isBlank(current.results[analyte]?.[field])) {
      plan.carriedDown[analyte] = { ...plan.carriedDown[analyte], [field]: top }
    }
  }
}

export function planPrefill(prefill: BloodTestPrefill, current: CurrentFormValues): PrefillPlan {
  const plan: PrefillPlan = { results: {}, carriedDown: {}, notes: {} }

  for (const analyte of BLOOD_TEST_ANALYTES) {
    // 已經填過或改過的項目一律不動，包括它原本的說明
    if (!isUntouched(current.results[analyte])) continue

    const analytePrefill = prefill.analytes[analyte]
    if (!analytePrefill.details) {
      if (NOTE_WHEN_MISSING.includes(analyte)) plan.notes[analyte] = MISSING_NOTE
      continue
    }
    plan.results[analyte] = {
      value: analytePrefill.value.status === 'filled' ? analytePrefill.value.value : undefined,
      details: { ...analytePrefill.details }
    }
    plan.notes[analyte] = describeAnalytePrefill(analytePrefill)
  }

  shareCommonValue(plan, 'instrument', current)
  shareCommonValue(plan, 'measuredAt', current)

  if (prefill.testDate !== undefined && !current.isTestDateDirty) {
    plan.testDate = prefill.testDate
    plan.notes.testDate = AI_FILLED_NOTE
  }

  if (prefill.hospitalName !== undefined && isBlank(current.hospitalName)) {
    plan.hospitalName = prefill.hospitalName
    plan.notes.hospitalName = AI_FILLED_NOTE
  }

  return plan
}

// 這次填入了幾個欄位（項目、檢驗日期、醫院），顯示在辨識結果的訊息裡
export function countPrefilledFields(plan: PrefillPlan): number {
  return (
    Object.keys(plan.results).length +
    (plan.testDate !== undefined ? 1 : 0) +
    (plan.hospitalName !== undefined ? 1 : 0)
  )
}
