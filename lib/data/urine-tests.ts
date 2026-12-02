import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  URINE_INFLAMMATION_SIGNS,
  URINE_SAMPLE_METHODS,
  UrineTestSchema,
  type UrineTest,
  type UrineTestWriteInput
} from '@/lib/schemas'

// 尿檢紀錄的讀寫（ADR-011 第 3b 步，見 docs/02-data-contract/urine-test.md）。
// 權限由 RLS 把關：飼主與 accepted caregiver 都能讀寫這隻貓的紀錄

const URINE_TEST_SELECT =
  'id, pet_id, test_date, hospital_name, usg, upc, sample_method, inflammation_signs, is_treating, notes, created_at'

// 用 Zod 驗證資料庫回傳的形狀，不用 as 斷言。Postgres numeric 經 PostgREST 回傳時是 number
const UrineTestRowSchema = z.object({
  id: z.string(),
  pet_id: z.string(),
  test_date: z.string(),
  hospital_name: z.string().nullable(),
  usg: z.number().nullable(),
  upc: z.number().nullable(),
  sample_method: z.enum(URINE_SAMPLE_METHODS),
  inflammation_signs: z.enum(URINE_INFLAMMATION_SIGNS),
  is_treating: z.boolean(),
  notes: z.string().nullable(),
  created_at: z.string()
})

export class UrineTestNotFoundError extends Error {
  constructor() {
    super('找不到這筆尿檢紀錄，可能已被刪除或沒有權限，請重新整理頁面')
    this.name = 'UrineTestNotFoundError'
  }
}

function toUrineTest(raw: unknown): UrineTest {
  const row = UrineTestRowSchema.parse(raw)
  // 讀取用的 schema 不含「不能晚於今天」等輸入規則，一筆異常資料不會讓整頁讀取失敗
  return UrineTestSchema.parse({
    id: row.id,
    petId: row.pet_id,
    testDate: row.test_date,
    hospitalName: row.hospital_name ?? undefined,
    usg: row.usg ?? undefined,
    upc: row.upc ?? undefined,
    sampleMethod: row.sample_method,
    inflammationSigns: row.inflammation_signs,
    isTreating: row.is_treating,
    notes: row.notes ?? undefined,
    createdAt: new Date(row.created_at).toISOString()
  })
}

function toRowValues(input: UrineTestWriteInput) {
  return {
    test_date: input.testDate,
    // 空白的文字欄位存成 null，不存空字串
    hospital_name: input.hospitalName ? input.hospitalName : null,
    usg: input.usg ?? null,
    upc: input.upc ?? null,
    sample_method: input.sampleMethod,
    inflammation_signs: input.inflammationSigns,
    is_treating: input.isTreating,
    notes: input.notes ? input.notes : null
  }
}

export async function listUrineTests(
  supabase: SupabaseClient,
  petId: string
): Promise<UrineTest[]> {
  const { data, error } = await supabase
    .from('urine_tests')
    .select(URINE_TEST_SELECT)
    .eq('pet_id', petId)
    .order('test_date', { ascending: false })
    // 同一天有多筆時以後建立的在前，和血檢清單一致
    .order('created_at', { ascending: false })

  if (error) throw new Error(`讀取尿檢紀錄失敗：${error.message}`)
  return (data ?? []).map(toUrineTest)
}

export async function getUrineTest(
  supabase: SupabaseClient,
  id: string
): Promise<UrineTest | null> {
  const { data, error } = await supabase
    .from('urine_tests')
    .select(URINE_TEST_SELECT)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`讀取尿檢紀錄失敗：${error.message}`)
  return data ? toUrineTest(data) : null
}

export async function createUrineTest(
  supabase: SupabaseClient,
  petId: string,
  input: UrineTestWriteInput
): Promise<UrineTest> {
  const { data, error } = await supabase
    .from('urine_tests')
    .insert({ pet_id: petId, ...toRowValues(input) })
    .select(URINE_TEST_SELECT)
    .single()

  if (error) throw new Error(`新增尿檢紀錄失敗：${error.message}`)
  return toUrineTest(data)
}

// 不更新 pet_id：紀錄不能被搬到另一隻貓。RLS 擋下時 Supabase 回傳 0 筆而不是 error，
// 必須用 .select() 確認真的有更新到
export async function updateUrineTest(
  supabase: SupabaseClient,
  id: string,
  input: UrineTestWriteInput
): Promise<UrineTest> {
  const { data, error } = await supabase
    .from('urine_tests')
    .update(toRowValues(input))
    .eq('id', id)
    .select(URINE_TEST_SELECT)

  if (error) throw new Error(`更新尿檢紀錄失敗：${error.message}`)
  const [row] = data ?? []
  if (row === undefined) throw new UrineTestNotFoundError()
  return toUrineTest(row)
}

export async function deleteUrineTest(supabase: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await supabase.from('urine_tests').delete().eq('id', id).select('id')

  if (error) throw new Error(`刪除尿檢紀錄失敗：${error.message}`)
  if (!data || data.length === 0) throw new UrineTestNotFoundError()
}
