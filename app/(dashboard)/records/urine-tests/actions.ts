'use server'

import { z } from 'zod'

import {
  UrineTestNotFoundError,
  createUrineTest,
  deleteUrineTest,
  updateUrineTest
} from '@/lib/data/urine-tests'
import { revalidateRecordsPages } from '@/lib/revalidate-records'
import { getCatProfile } from '@/lib/data/cat-profile'
import {
  UrineTestWriteSchema,
  TEST_DATE_IN_FUTURE_MESSAGE,
  type UrineTestWriteInput
} from '@/lib/schemas'
import { createClient } from '@/lib/supabase/server'

// 尿檢紀錄的新增、編輯、刪除（ADR-011 第 3b 步）。
// petId 不讓 client 傳入：新增時由登入者的貓決定，編輯與刪除由 RLS 限制只能動自己貓的紀錄

const recordIdSchema = z.string().uuid()

export type UrineTestActionState = {
  status: 'idle' | 'error' | 'success'
  message?: string
}

const INVALID_INPUT_MESSAGE = '資料格式有誤，請確認欄位內容後再試一次'
const SESSION_EXPIRED_MESSAGE = '登入狀態已過期，請重新登入'

// 表單已經用裝置的今天檢查過日期，伺服器還會擋下的通常只剩裝置日期設錯（比伺服器快兩天以上）。
// 這時說明原因並提醒檢查日期，不只顯示格式有誤
function toInvalidInputMessage(issues: readonly { message: string }[]): string {
  return issues.some((issue) => issue.message === TEST_DATE_IN_FUTURE_MESSAGE)
    ? `${TEST_DATE_IN_FUTURE_MESSAGE}，請確認手機或電腦的日期是否正確`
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
    message: error instanceof UrineTestNotFoundError ? error.message : fallbackMessage
  }
}

export async function createUrineTestAction(
  _prevState: UrineTestActionState,
  input: UrineTestWriteInput
): Promise<UrineTestActionState> {
  const parsed = UrineTestWriteSchema.safeParse(input)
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
    await createUrineTest(supabase, catProfile.id, parsed.data)
  } catch (error) {
    return toErrorState(error, '新增尿檢紀錄失敗', '新增失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}

export async function updateUrineTestAction(
  _prevState: UrineTestActionState,
  input: { id: string; values: UrineTestWriteInput }
): Promise<UrineTestActionState> {
  const id = recordIdSchema.safeParse(input.id)
  const parsed = UrineTestWriteSchema.safeParse(input.values)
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
    await updateUrineTest(supabase, id.data, parsed.data)
  } catch (error) {
    return toErrorState(error, '更新尿檢紀錄失敗', '儲存失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}

export async function deleteUrineTestAction(
  _prevState: UrineTestActionState,
  id: string
): Promise<UrineTestActionState> {
  const parsedId = recordIdSchema.safeParse(id)
  if (!parsedId.success) return { status: 'error', message: '找不到這筆尿檢紀錄' }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  try {
    await deleteUrineTest(supabase, parsedId.data)
  } catch (error) {
    return toErrorState(error, '刪除尿檢紀錄失敗', '刪除失敗，請稍後再試')
  }

  revalidateRecordsPages()
  return { status: 'success' }
}
