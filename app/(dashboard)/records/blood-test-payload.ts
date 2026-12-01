import { z } from 'zod'

import { BloodTestWriteSchema } from '@/lib/schemas'

// 新增與編輯血檢的 Server Action 共用的輸入格式。
// petId 與紀錄 id 不在這裡：petId 由伺服器依登入者的貓決定，紀錄 id 另外傳入
export const BloodTestPayloadSchema = z.object({
  test: BloodTestWriteSchema,
  // 使用者是否勾選「我已對照報告核對所有數值」（ADR-011 決策 4）
  hasConfirmedReport: z.boolean()
})

export type BloodTestPayload = z.input<typeof BloodTestPayloadSchema>

// 有任何 AI 辨識填入、且使用者沒有改過的數值時，必須先確認核對才能儲存。
// 表單上已經擋過，伺服器端再檢查一次，避免繞過畫面直接呼叫
export function isMissingReportConfirmation(payload: z.output<typeof BloodTestPayloadSchema>) {
  return (
    !payload.hasConfirmedReport &&
    payload.test.results.some((result) => result.source === 'AI_EXTRACTED')
  )
}

export const REPORT_CONFIRMATION_REQUIRED_MESSAGE = '請先對照報告核對 AI 填入的數值，並勾選確認'
