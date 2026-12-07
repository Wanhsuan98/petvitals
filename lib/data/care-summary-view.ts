import type { SupabaseClient } from '@supabase/supabase-js'

import { getRemainingAiUsage } from '@/lib/data/ai-usage'
import {
  getCareSummary,
  getLatestCareRecordAt,
  type SavedCareSummary
} from '@/lib/data/care-summaries'
import { toTaipeiDateString } from '@/lib/utils'

// 首頁與回診報告的 AI 摘要區塊共用的資料（ADR-018）。都是輔助資訊：任何一項讀取失敗時降級
// （沒有摘要、不顯示次數、不提示有新紀錄），不能讓首頁或報告跟著整頁壞掉
export interface CareSummaryViewData {
  saved: SavedCareSummary | null
  remaining: number | undefined
  isStale: boolean
}

async function orFallback<T>(promise: Promise<T>, fallback: T, label: string): Promise<T> {
  try {
    return await promise
  } catch (error) {
    console.error(`[ai] ${label}`, error instanceof Error ? error.message : error)
    return fallback
  }
}

export async function loadCareSummaryView(
  supabase: SupabaseClient,
  petId: string
): Promise<CareSummaryViewData> {
  const [saved, remaining, latestRecordAt] = await Promise.all([
    orFallback(getCareSummary(supabase, petId), null, '讀取照護摘要失敗'),
    orFallback<number | undefined>(
      getRemainingAiUsage(supabase, petId, 'CARE_SUMMARY', toTaipeiDateString(new Date())),
      undefined,
      '讀取摘要剩餘次數失敗'
    ),
    orFallback(getLatestCareRecordAt(supabase, petId), null, '讀取最新紀錄時間失敗')
  ])
  return {
    saved,
    remaining,
    isStale: saved !== null && latestRecordAt !== null && latestRecordAt > saved.generatedAt
  }
}
