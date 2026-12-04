import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  PRESCRIPTION_KINDS,
  PrescriptionSchema,
  type Prescription,
  type PrescriptionWriteInput
} from '@/lib/schemas'

// 醫囑與用藥的讀寫（ADR-015，見 docs/02-data-contract/prescription.md）。
// 權限由 RLS 把關：飼主與 accepted caregiver 都能讀寫這隻貓的清單

const PRESCRIPTION_SELECT =
  'id, pet_id, name, kind, dosage, start_date, end_date, notes, created_at'

// 用 Zod 驗證資料庫回傳的形狀，不用 as 斷言
const PrescriptionRowSchema = z.object({
  id: z.string(),
  pet_id: z.string(),
  name: z.string(),
  kind: z.enum(PRESCRIPTION_KINDS),
  dosage: z.string().nullable(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  notes: z.string().nullable(),
  created_at: z.string()
})

export class PrescriptionNotFoundError extends Error {
  constructor() {
    super('找不到這個項目，可能已被刪除或沒有權限，請重新整理頁面')
    this.name = 'PrescriptionNotFoundError'
  }
}

function toPrescription(raw: unknown): Prescription {
  const row = PrescriptionRowSchema.parse(raw)
  return PrescriptionSchema.parse({
    id: row.id,
    petId: row.pet_id,
    name: row.name,
    kind: row.kind,
    dosage: row.dosage ?? undefined,
    startDate: row.start_date ?? undefined,
    endDate: row.end_date ?? undefined,
    notes: row.notes ?? undefined,
    createdAt: new Date(row.created_at).toISOString()
  })
}

function toRowValues(input: PrescriptionWriteInput) {
  return {
    name: input.name,
    kind: input.kind,
    // 空白的文字與日期欄位存成 null，不存空字串
    dosage: input.dosage ? input.dosage : null,
    start_date: input.startDate ?? null,
    end_date: input.endDate ?? null,
    notes: input.notes ? input.notes : null
  }
}

// 排序在畫面端依狀態分組後處理（lib/prescriptions.ts），這裡只固定一個穩定的順序
export async function listPrescriptions(
  supabase: SupabaseClient,
  petId: string
): Promise<Prescription[]> {
  const { data, error } = await supabase
    .from('prescriptions')
    .select(PRESCRIPTION_SELECT)
    .eq('pet_id', petId)
    .order('created_at', { ascending: true })

  if (error) throw new Error(`讀取醫囑與用藥失敗：${error.message}`)
  return (data ?? []).map(toPrescription)
}

export async function getPrescription(
  supabase: SupabaseClient,
  id: string
): Promise<Prescription | null> {
  const { data, error } = await supabase
    .from('prescriptions')
    .select(PRESCRIPTION_SELECT)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`讀取醫囑與用藥失敗：${error.message}`)
  return data ? toPrescription(data) : null
}

export async function createPrescription(
  supabase: SupabaseClient,
  petId: string,
  input: PrescriptionWriteInput
): Promise<Prescription> {
  const { data, error } = await supabase
    .from('prescriptions')
    .insert({ pet_id: petId, ...toRowValues(input) })
    .select(PRESCRIPTION_SELECT)
    .single()

  if (error) throw new Error(`新增醫囑與用藥失敗：${error.message}`)
  return toPrescription(data)
}

// 不更新 pet_id：項目不能被搬到另一隻貓。RLS 擋下時 Supabase 回傳 0 筆而不是 error，
// 必須用 .select() 確認真的有更新到
export async function updatePrescription(
  supabase: SupabaseClient,
  id: string,
  input: PrescriptionWriteInput
): Promise<Prescription> {
  const { data, error } = await supabase
    .from('prescriptions')
    .update(toRowValues(input))
    .eq('id', id)
    .select(PRESCRIPTION_SELECT)

  if (error) throw new Error(`更新醫囑與用藥失敗：${error.message}`)
  const [row] = data ?? []
  if (row === undefined) throw new PrescriptionNotFoundError()
  return toPrescription(row)
}

export async function deletePrescription(supabase: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await supabase.from('prescriptions').delete().eq('id', id).select('id')

  if (error) throw new Error(`刪除醫囑與用藥失敗：${error.message}`)
  if (!data || data.length === 0) throw new PrescriptionNotFoundError()
}
