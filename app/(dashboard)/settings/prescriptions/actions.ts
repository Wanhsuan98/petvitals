'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { getCatProfile } from '@/lib/data/cat-profile'
import {
  createPrescription,
  deletePrescription,
  PrescriptionNotFoundError,
  updatePrescription
} from '@/lib/data/prescriptions'
import { PrescriptionWriteSchema, type PrescriptionWriteInput } from '@/lib/schemas'
import { createClient } from '@/lib/supabase/server'

// 醫囑與用藥的新增、編輯、刪除（ADR-015）。
// petId 不讓 client 傳入：新增時由登入者的貓決定，編輯與刪除由 RLS 限制只能動自己貓的項目

const recordIdSchema = z.string().uuid()

export type PrescriptionActionState = {
  status: 'idle' | 'error' | 'success'
  message?: string
}

const INVALID_INPUT_MESSAGE = '資料格式有誤，請確認欄位內容後再試一次'
const SESSION_EXPIRED_MESSAGE = '登入狀態已過期，請重新登入'

// 首頁的用藥卡片、設定頁的使用中項目數、清單頁；回診報告每次都重新讀取，不需要刷新
function revalidatePrescriptionPages(): void {
  revalidatePath('/')
  revalidatePath('/settings')
  revalidatePath('/settings/prescriptions')
}

// 資料庫的原始錯誤訊息（資料表、欄位名稱）不回傳到瀏覽器；
// 只有「找不到項目」這類使用者能理解、也能採取行動的錯誤才原樣顯示
function toErrorState(
  error: unknown,
  logLabel: string,
  fallbackMessage: string
): { status: 'error'; message: string } {
  console.error(logLabel, error)
  return {
    status: 'error',
    message: error instanceof PrescriptionNotFoundError ? error.message : fallbackMessage
  }
}

export async function createPrescriptionAction(
  _prevState: PrescriptionActionState,
  input: PrescriptionWriteInput
): Promise<PrescriptionActionState> {
  const parsed = PrescriptionWriteSchema.safeParse(input)
  if (!parsed.success) return { status: 'error', message: INVALID_INPUT_MESSAGE }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  const catProfile = await getCatProfile(supabase, user.id)
  if (!catProfile) return { status: 'error', message: '請先到設定頁建立貓咪資料' }

  try {
    await createPrescription(supabase, catProfile.id, parsed.data)
  } catch (error) {
    return toErrorState(error, '新增醫囑與用藥失敗', '新增失敗，請稍後再試')
  }

  revalidatePrescriptionPages()
  return { status: 'success' }
}

export async function updatePrescriptionAction(
  _prevState: PrescriptionActionState,
  input: { id: string; values: PrescriptionWriteInput }
): Promise<PrescriptionActionState> {
  const id = recordIdSchema.safeParse(input.id)
  const parsed = PrescriptionWriteSchema.safeParse(input.values)
  if (!id.success || !parsed.success) return { status: 'error', message: INVALID_INPUT_MESSAGE }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  try {
    await updatePrescription(supabase, id.data, parsed.data)
  } catch (error) {
    return toErrorState(error, '更新醫囑與用藥失敗', '儲存失敗，請稍後再試')
  }

  revalidatePrescriptionPages()
  return { status: 'success' }
}

export async function deletePrescriptionAction(
  _prevState: PrescriptionActionState,
  id: string
): Promise<PrescriptionActionState> {
  const parsedId = recordIdSchema.safeParse(id)
  if (!parsedId.success) return { status: 'error', message: '找不到這個項目' }

  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: SESSION_EXPIRED_MESSAGE }

  try {
    await deletePrescription(supabase, parsedId.data)
  } catch (error) {
    return toErrorState(error, '刪除醫囑與用藥失敗', '刪除失敗，請稍後再試')
  }

  revalidatePrescriptionPages()
  return { status: 'success' }
}
