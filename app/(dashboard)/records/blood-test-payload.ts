import { z } from 'zod'

import { BloodTestWriteSchema, type BloodTestResult } from '@/lib/schemas'

// 新增與編輯血檢的 Server Action 共用的輸入格式。
// petId 與紀錄 id 不在這裡：petId 由伺服器依登入者的貓決定，紀錄 id 另外傳入
export const BloodTestPayloadSchema = z.object({
  test: BloodTestWriteSchema,
  // 使用者是否勾選「我已對照報告核對所有數值」（ADR-011 決策 4）
  hasConfirmedReport: z.boolean()
})

export type BloodTestPayload = z.input<typeof BloodTestPayloadSchema>

type ConfirmableResult = Pick<BloodTestResult, 'analyte' | 'value' | 'source'>

// 這次儲存有新的 AI 辨識數值時，必須先確認核對才能儲存。
// 表單上已經擋過，伺服器端再檢查一次，避免繞過畫面直接呼叫。
// previousResults 是編輯前資料庫裡的結果：數值沒改的 AI 項目在新增時已經核對過，不再要求
// （編輯畫面沒有 AI 辨識，也沒有核對勾選框，不排除的話這筆紀錄就存不了）
export function isMissingReportConfirmation(
  payload: z.output<typeof BloodTestPayloadSchema>,
  previousResults: readonly ConfirmableResult[] = []
) {
  if (payload.hasConfirmedReport) return false
  return payload.test.results.some(
    (result) =>
      result.source === 'AI_EXTRACTED' &&
      !previousResults.some(
        (previous) =>
          previous.analyte === result.analyte &&
          previous.source === 'AI_EXTRACTED' &&
          previous.value === result.value
      )
  )
}

export const REPORT_CONFIRMATION_REQUIRED_MESSAGE = '請先對照報告核對 AI 填入的數值，並勾選確認'
