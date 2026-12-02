import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  BLOOD_PRESSURE_METHODS,
  BLOOD_PRESSURE_SETTINGS,
  BloodPressureReadingSchema,
  type BloodPressureReading,
  type BloodPressureWriteInput
} from '@/lib/schemas'

// 血壓紀錄的讀寫（ADR-011 第 3a 步，見 docs/02-data-contract/blood-pressure.md）。
// 權限由 RLS 把關：飼主與 accepted caregiver 都能讀寫這隻貓的紀錄

const BLOOD_PRESSURE_SELECT =
  'id, pet_id, measured_at, systolic_mmhg, reading_count, method, setting, is_treating, notes, created_at'

// 用 Zod 驗證資料庫回傳的形狀，不用 as 斷言
const BloodPressureRowSchema = z.object({
  id: z.string(),
  pet_id: z.string(),
  measured_at: z.string(),
  systolic_mmhg: z.number(),
  reading_count: z.number().nullable(),
  method: z.enum(BLOOD_PRESSURE_METHODS),
  setting: z.enum(BLOOD_PRESSURE_SETTINGS),
  is_treating: z.boolean(),
  notes: z.string().nullable(),
  created_at: z.string()
})

export class BloodPressureReadingNotFoundError extends Error {
  constructor() {
    super('找不到這筆血壓紀錄，可能已被刪除或沒有權限，請重新整理頁面')
    this.name = 'BloodPressureReadingNotFoundError'
  }
}

// Postgres timestamptz 回傳的是帶數字時區偏移的格式（如 +00:00），先正規化成 Z 結尾的 ISO
function toIsoString(timestamp: string): string {
  return new Date(timestamp).toISOString()
}

function toBloodPressureReading(raw: unknown): BloodPressureReading {
  const row = BloodPressureRowSchema.parse(raw)
  // 讀取用的 schema 不含「不能晚於現在」等輸入規則，一筆異常資料不會讓整頁讀取失敗
  return BloodPressureReadingSchema.parse({
    id: row.id,
    petId: row.pet_id,
    measuredAt: toIsoString(row.measured_at),
    systolicMmHg: row.systolic_mmhg,
    readingCount: row.reading_count ?? undefined,
    method: row.method,
    setting: row.setting,
    isTreating: row.is_treating,
    notes: row.notes ?? undefined,
    createdAt: toIsoString(row.created_at)
  })
}

function toRowValues(input: BloodPressureWriteInput) {
  return {
    measured_at: input.measuredAt,
    systolic_mmhg: input.systolicMmHg,
    reading_count: input.readingCount ?? null,
    method: input.method,
    setting: input.setting,
    is_treating: input.isTreating,
    // 空白備註存成 null，不存空字串
    notes: input.notes ? input.notes : null
  }
}

export async function listBloodPressureReadings(
  supabase: SupabaseClient,
  petId: string
): Promise<BloodPressureReading[]> {
  const { data, error } = await supabase
    .from('blood_pressure_readings')
    .select(BLOOD_PRESSURE_SELECT)
    .eq('pet_id', petId)
    .order('measured_at', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) throw new Error(`讀取血壓紀錄失敗：${error.message}`)
  return (data ?? []).map(toBloodPressureReading)
}

export async function getBloodPressureReading(
  supabase: SupabaseClient,
  id: string
): Promise<BloodPressureReading | null> {
  const { data, error } = await supabase
    .from('blood_pressure_readings')
    .select(BLOOD_PRESSURE_SELECT)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`讀取血壓紀錄失敗：${error.message}`)
  return data ? toBloodPressureReading(data) : null
}

export async function createBloodPressureReading(
  supabase: SupabaseClient,
  petId: string,
  input: BloodPressureWriteInput
): Promise<BloodPressureReading> {
  const { data, error } = await supabase
    .from('blood_pressure_readings')
    .insert({ pet_id: petId, ...toRowValues(input) })
    .select(BLOOD_PRESSURE_SELECT)
    .single()

  if (error) throw new Error(`新增血壓紀錄失敗：${error.message}`)
  return toBloodPressureReading(data)
}

// 不更新 pet_id：紀錄不能被搬到另一隻貓。RLS 擋下時 Supabase 回傳 0 筆而不是 error，
// 必須用 .select() 確認真的有更新到
export async function updateBloodPressureReading(
  supabase: SupabaseClient,
  id: string,
  input: BloodPressureWriteInput
): Promise<BloodPressureReading> {
  const { data, error } = await supabase
    .from('blood_pressure_readings')
    .update(toRowValues(input))
    .eq('id', id)
    .select(BLOOD_PRESSURE_SELECT)

  if (error) throw new Error(`更新血壓紀錄失敗：${error.message}`)
  const [row] = data ?? []
  if (row === undefined) throw new BloodPressureReadingNotFoundError()
  return toBloodPressureReading(row)
}

export async function deleteBloodPressureReading(
  supabase: SupabaseClient,
  id: string
): Promise<void> {
  const { data, error } = await supabase
    .from('blood_pressure_readings')
    .delete()
    .eq('id', id)
    .select('id')

  if (error) throw new Error(`刪除血壓紀錄失敗：${error.message}`)
  if (!data || data.length === 0) throw new BloodPressureReadingNotFoundError()
}
