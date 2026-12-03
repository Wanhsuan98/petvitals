'use server'

import { z } from 'zod'

import {
  BloodPressureReadingNotFoundError,
  createBloodPressureReading,
  deleteBloodPressureReading,
  updateBloodPressureReading
} from '@/lib/data/blood-pressure'
import { revalidateRecordsPages } from '@/lib/revalidate-records'
import { getCatProfile } from '@/lib/data/cat-profile'
import {
  BloodPressureWriteSchema,
  MEASURED_AT_IN_FUTURE_MESSAGE,
  type BloodPressureWriteInput
} from '@/lib/schemas'
import { createClient } from '@/lib/supabase/server'

// 血壓紀錄的新增、編輯、刪除（ADR-011 第 3a 步）。
// petId 不讓 client 傳入：新增時由登入者的貓決定，編輯與刪除由 RLS 限制只能動自己貓的紀錄

const recordIdSchema = z.string().uuid()

export type BloodPressureActionState = {
  status: 'idle' | 'error' | 'success'
  message?: string
}

const INVALID_INPUT_MESSAGE = '資料格式有誤，請確認欄位內容後再試一次'
const SESSION_EXPIRED_MESSAGE = '登入狀態已過期，請重新登入'

// 表單已經檢查過欄位，伺服器還會擋下的通常只剩「測量時間晚於現在」：裝置時鐘比伺服器快很多時，
// 表單覺得是現在、伺服器覺得是未來。這時說明原因並提醒檢查時鐘，不只顯示格式有誤
function toInvalidInputMessage(issues: readonly { message: string }[]): string {
  return issues.some((issue) => issue.message === MEASURED_AT_IN_FUTURE_MESSAGE)
    ? `${MEASURED_AT_IN_FUTURE_MESSAGE}，請確認手機或電腦的時間是否正確`
    : INVALID_INPUT_MESSAGE
}

// 資料庫的原始錯誤訊息（資料表、欄位名稱）不回傳到瀏覽器；
// 只有「找不到紀錄」這類使用者能理解、也能採取行動的錯誤才原樣顯示
function toErrorState(
  error: unknown,
  logLabel: string,
  fallbackMessage: string
): { status: 'error'; message: string } {
  console.error(logLabel, error)
  return {
    status: 'error',
    message: error instanceof BloodPressureReadingNotFoundError ? error.message : fallbackMessage
  }
}

export async function createBloodPressureAction(
  _prevState: BloodPressureActionState,
  input: BloodPressureWriteInput
): Promise<BloodPressureActionState> {
  const parsed = BloodPressureWriteSchema.safeParse(input)
  if (!parsed.success) {
    return { status: 'error', message: toInvalidInputMessage(parsed.error.issues) }
  }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  const catProfile = await getCatProfile(supabase, user.id)
  if (!catProfile) return { status: 'error', message: '請先到設定頁建立貓咪資料' }

  try {
    await createBloodPressureReading(supabase, catProfile.id, parsed.data)
  } catch (error) {
    return toErrorState(error, '新增血壓紀錄失敗', '新增失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}

export async function updateBloodPressureAction(
  _prevState: BloodPressureActionState,
  input: { id: string; values: BloodPressureWriteInput }
): Promise<BloodPressureActionState> {
  const id = recordIdSchema.safeParse(input.id)
  const parsed = BloodPressureWriteSchema.safeParse(input.values)
  if (!id.success) return { status: 'error', message: INVALID_INPUT_MESSAGE }
  if (!parsed.success) {
    return { status: 'error', message: toInvalidInputMessage(parsed.error.issues) }
  }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  try {
    await updateBloodPressureReading(supabase, id.data, parsed.data)
  } catch (error) {
    return toErrorState(error, '更新血壓紀錄失敗', '儲存失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}

export async function deleteBloodPressureAction(
  _prevState: BloodPressureActionState,
  id: string
): Promise<BloodPressureActionState> {
  const parsedId = recordIdSchema.safeParse(id)
  if (!parsedId.success) return { status: 'error', message: '找不到這筆血壓紀錄' }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  try {
    await deleteBloodPressureReading(supabase, parsedId.data)
  } catch (error) {
    return toErrorState(error, '刪除血壓紀錄失敗', '刪除失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}
