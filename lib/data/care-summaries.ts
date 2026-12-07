import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { StoredCareSummarySchema, type StoredCareSummary } from '@/lib/ai/care-summary-output'

// 最近一次的 AI 回診前照護摘要（ADR-018，見 docs/02-data-contract/care-summary.md）。
// 每隻貓只保存一份，再產生就覆蓋。權限由 RLS 把關：飼主與 accepted caregiver 都能讀寫

export interface SavedCareSummary {
  summary: StoredCareSummary
  periodStart: string
  periodEnd: string
  generatedAt: string
}

const CareSummaryRowSchema = z.object({
  content: z.unknown(),
  period_start: z.string(),
  period_end: z.string(),
  generated_at: z.string()
})

export async function getCareSummary(
  supabase: SupabaseClient,
  petId: string
): Promise<SavedCareSummary | null> {
  const { data, error } = await supabase
    .from('care_summaries')
    .select('content, period_start, period_end, generated_at')
    .eq('pet_id', petId)
    .maybeSingle()

  if (error) throw new Error(`讀取照護摘要失敗：${error.message}`)
  if (!data) return null

  const row = CareSummaryRowSchema.parse(data)
  const content = StoredCareSummarySchema.safeParse(row.content)
  // 內容格式不符（例如日後改了格式）時當作沒有摘要，讓使用者重新產生，不讓整頁讀取失敗
  if (!content.success) {
    console.error('[ai] 照護摘要格式不符，當作沒有摘要')
    return null
  }
  return {
    summary: content.data,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    generatedAt: new Date(row.generated_at).toISOString()
  }
}

export async function saveCareSummary(
  supabase: SupabaseClient,
  petId: string,
  summary: StoredCareSummary,
  period: { start: string; end: string },
  // 讀取輸入資料的時間（不是 AI 回應的時間）：產生期間新增的紀錄沒有進摘要，
  // 用讀取時間比對才會出現「有新增的紀錄」提示
  generatedAt: string
): Promise<SavedCareSummary> {
  const { error } = await supabase.from('care_summaries').upsert(
    {
      pet_id: petId,
      content: summary,
      period_start: period.start,
      period_end: period.end,
      generated_at: generatedAt
    },
    { onConflict: 'pet_id' }
  )

  if (error) throw new Error(`保存照護摘要失敗：${error.message}`)
  return { summary, periodStart: period.start, periodEnd: period.end, generatedAt }
}

// 摘要產生之後是否有新增的紀錄：各表最新一筆的建立時間取最大值。
// 只看新增，不看修改（多數表沒有 updated_at）；用來在畫面提示「之後有新紀錄，可以重新整理」
const CARE_RECORD_TABLES = [
  'daily_care_logs',
  'blood_tests',
  'blood_pressure_readings',
  'urine_tests',
  'prescriptions'
] as const

const CreatedAtRowsSchema = z.array(z.object({ created_at: z.string() }))

export async function getLatestCareRecordAt(
  supabase: SupabaseClient,
  petId: string
): Promise<string | null> {
  const latest = await Promise.all(
    CARE_RECORD_TABLES.map(async (table) => {
      const { data, error } = await supabase
        .from(table)
        .select('created_at')
        .eq('pet_id', petId)
        .order('created_at', { ascending: false })
        .limit(1)
      if (error) throw new Error(`讀取最新紀錄時間失敗：${error.message}`)
      const [row] = CreatedAtRowsSchema.parse(data ?? [])
      return row ? new Date(row.created_at).toISOString() : null
    })
  )
  return latest.reduce<string | null>(
    (max, value) => (value !== null && (max === null || value > max) ? value : max),
    null
  )
}
