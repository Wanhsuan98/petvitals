import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  BLOOD_TEST_ANALYTES,
  BLOOD_TEST_RESULT_SOURCES,
  StoredBloodTestSchema,
  type BloodTest,
  type BloodTestResult,
  type BloodTestWriteInput
} from '@/lib/schemas'

// 血檢的讀寫（ADR-011，見 docs/02-data-contract/blood-test.md）。
// 讀取：blood_tests 連同 blood_test_results 一起查出。
// 寫入：一律透過 save_blood_test 資料庫函式，檢驗與所有項目結果在同一個交易內寫入。
// blood_tests 的舊欄位（bun、creatinine…）只由 save_blood_test 雙寫，這裡不再讀取

const BLOOD_TEST_SELECT =
  'id, pet_id, test_date, hospital_name, notes, verified_at, created_at, blood_test_results (analyte, value, raw_value_text, raw_unit, reference_range_text, reference_low, reference_high, measured_at, instrument, source)'

// Postgres numeric 經 PostgREST 回傳時是 number；用 Zod 驗證形狀，不用 as 斷言
const ResultRowSchema = z.object({
  analyte: z.enum(BLOOD_TEST_ANALYTES),
  value: z.number().nullable(),
  raw_value_text: z.string().nullable(),
  raw_unit: z.string().nullable(),
  reference_range_text: z.string().nullable(),
  reference_low: z.number().nullable(),
  reference_high: z.number().nullable(),
  measured_at: z.string().nullable(),
  instrument: z.string().nullable(),
  source: z.enum(BLOOD_TEST_RESULT_SOURCES)
})

const BloodTestRowSchema = z.object({
  id: z.string(),
  pet_id: z.string(),
  test_date: z.string(),
  hospital_name: z.string().nullable(),
  notes: z.string().nullable(),
  verified_at: z.string(),
  created_at: z.string(),
  blood_test_results: z.array(ResultRowSchema)
})

type ResultRow = z.infer<typeof ResultRowSchema>

// Postgres timestamptz 回傳的是帶數字時區偏移的格式（如 +00:00），
// 不是 zod z.string().datetime() 預設要求的 'Z' 結尾格式，需要先正規化
function toIsoString(timestamp: string): string {
  return new Date(timestamp).toISOString()
}

function toResult(row: ResultRow) {
  return {
    analyte: row.analyte,
    value: row.value ?? undefined,
    rawValueText: row.raw_value_text ?? undefined,
    rawUnit: row.raw_unit ?? undefined,
    referenceRangeText: row.reference_range_text ?? undefined,
    referenceLow: row.reference_low ?? undefined,
    referenceHigh: row.reference_high ?? undefined,
    measuredAt: row.measured_at ? toIsoString(row.measured_at) : undefined,
    instrument: row.instrument ?? undefined,
    source: row.source
  }
}

function toBloodTest(raw: unknown): BloodTest {
  const row = BloodTestRowSchema.parse(raw)
  return StoredBloodTestSchema.parse({
    id: row.id,
    petId: row.pet_id,
    testDate: row.test_date,
    hospitalName: row.hospital_name ?? undefined,
    notes: row.notes ?? undefined,
    // 依項目代碼的順序排列，畫面上不受資料庫回傳順序影響
    results: row.blood_test_results
      .map(toResult)
      .sort(
        (a, b) => BLOOD_TEST_ANALYTES.indexOf(a.analyte) - BLOOD_TEST_ANALYTES.indexOf(b.analyte)
      ),
    verifiedAt: toIsoString(row.verified_at),
    createdAt: toIsoString(row.created_at)
  })
}

export async function listBloodTests(
  supabase: SupabaseClient,
  petId: string
): Promise<BloodTest[]> {
  const { data, error } = await supabase
    .from('blood_tests')
    .select(BLOOD_TEST_SELECT)
    .eq('pet_id', petId)
    .order('test_date', { ascending: false })
    // 同一天有多筆時以後建立的為準，跟 compareBloodTestsChronologically 的排序一致
    .order('created_at', { ascending: false })

  if (error) throw new Error(`讀取血檢紀錄失敗：${error.message}`)
  return (data ?? []).map(toBloodTest)
}

export class BloodTestNotFoundError extends Error {
  constructor() {
    super('找不到這筆血檢紀錄，可能已被刪除或沒有權限，請重新整理頁面')
    this.name = 'BloodTestNotFoundError'
  }
}

export async function getBloodTest(
  supabase: SupabaseClient,
  id: string
): Promise<BloodTest | null> {
  const { data, error } = await supabase
    .from('blood_tests')
    .select(BLOOD_TEST_SELECT)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`讀取血檢紀錄失敗：${error.message}`)
  return data ? toBloodTest(data) : null
}

// save_blood_test 的 p_results：欄位名稱與 blood_test_results 相同，沒有的值送 null
export function toResultPayload(result: BloodTestResult) {
  return {
    analyte: result.analyte,
    value: result.value ?? null,
    raw_value_text: result.rawValueText ?? null,
    raw_unit: result.rawUnit ?? null,
    reference_range_text: result.referenceRangeText ?? null,
    reference_low: result.referenceLow ?? null,
    reference_high: result.referenceHigh ?? null,
    measured_at: result.measuredAt ?? null,
    instrument: result.instrument ?? null,
    source: result.source
  }
}

async function saveBloodTest(
  supabase: SupabaseClient,
  target: { id: string } | { petId: string },
  input: BloodTestWriteInput
): Promise<string> {
  const { data, error } = await supabase.rpc('save_blood_test', {
    p_id: 'id' in target ? target.id : null,
    p_pet_id: 'petId' in target ? target.petId : null,
    p_test_date: input.testDate,
    p_hospital_name: input.hospitalName || null,
    p_notes: input.notes || null,
    p_results: input.results.map(toResultPayload)
  })

  if (error) {
    // 編輯時 RLS 擋下或紀錄已被刪除，函式會回 BLOOD_TEST_NOT_FOUND
    if (error.message.includes('BLOOD_TEST_NOT_FOUND')) throw new BloodTestNotFoundError()
    throw new Error(`儲存血檢紀錄失敗：${error.message}`)
  }
  if (typeof data !== 'string') throw new Error('儲存血檢紀錄失敗：沒有回傳紀錄 id')
  return data
}

export async function createBloodTest(
  supabase: SupabaseClient,
  petId: string,
  input: BloodTestWriteInput
): Promise<string> {
  return saveBloodTest(supabase, { petId }, input)
}

// 不更新 pet_id：紀錄不能被搬到另一隻貓。編輯時整批取代原本的項目結果
export async function updateBloodTest(
  supabase: SupabaseClient,
  id: string,
  input: BloodTestWriteInput
): Promise<string> {
  return saveBloodTest(supabase, { id }, input)
}

// 項目結果透過外鍵 on delete cascade 一起刪除
export async function deleteBloodTest(supabase: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await supabase.from('blood_tests').delete().eq('id', id).select('id')

  if (error) throw new Error(`刪除血檢紀錄失敗：${error.message}`)
  if (!data || data.length === 0) throw new BloodTestNotFoundError()
}
