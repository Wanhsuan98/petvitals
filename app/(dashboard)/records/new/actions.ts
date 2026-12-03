'use server'

import { revalidateRecordsPages } from '@/lib/revalidate-records'
import { createBloodTest } from '@/lib/data/blood-tests'
import { getCatProfile } from '@/lib/data/cat-profile'
import { createClient } from '@/lib/supabase/server'

import {
  BloodTestPayloadSchema,
  isMissingReportConfirmation,
  REPORT_CONFIRMATION_REQUIRED_MESSAGE,
  type BloodTestPayload
} from '../blood-test-payload'

export type CreateBloodTestState = {
  status: 'idle' | 'error' | 'success'
  message?: string
}

// petId 不讓 client 傳入，一律由已登入使用者的貓咪資料在 server 端查出，避免被偽造
export async function createBloodTestAction(
  _prevState: CreateBloodTestState,
  input: BloodTestPayload
): Promise<CreateBloodTestState> {
  const parsed = BloodTestPayloadSchema.safeParse(input)
  if (!parsed.success) {
    return { status: 'error', message: '資料格式有誤，請確認欄位內容後再試一次' }
  }
  if (isMissingReportConfirmation(parsed.data)) {
    return { status: 'error', message: REPORT_CONFIRMATION_REQUIRED_MESSAGE }
  }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) {
    return { status: 'error', message: '登入狀態已過期，請重新登入' }
  }

  const catProfile = await getCatProfile(supabase, user.id)
  if (!catProfile) {
    return { status: 'error', message: '請先到設定頁建立貓咪資料' }
  }

  try {
    await createBloodTest(supabase, catProfile.id, parsed.data.test)
  } catch (error) {
    // 資料庫的原始錯誤訊息（資料表、欄位名稱）不回傳到瀏覽器
    console.error('新增血檢紀錄失敗', error)
    return { status: 'error', message: '新增失敗，請稍後再試' }
  }

  revalidateRecordsPages()

  return { status: 'success' }
}
