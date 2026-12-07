import type { SupabaseClient } from '@supabase/supabase-js'

import { getCareSummary, type SavedCareSummary } from '@/lib/data/care-summaries'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { countPendingInvitationsForUser } from '@/lib/data/pet-caregivers'
import { listPrescriptions } from '@/lib/data/prescriptions'
import { requireCatProfile } from '@/lib/require-cat-profile'
import type { Prescription } from '@/lib/schemas'
import { toTaipeiDateString } from '@/lib/utils'

import { DashboardHomeClient } from './dashboard-home-client'

// 鈴鐺角標只是輔助資訊：查詢失敗時降級成 0，不能讓打卡與今日狀態跟著整頁壞掉。
// 對 owner 而言首頁原本完全不會碰 pet_caregivers，而這張表的 RLS 發生過無限遞迴事故
async function getPendingInvitationCount(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  try {
    return await countPendingInvitationsForUser(supabase, userId)
  } catch (error) {
    console.error('讀取待處理邀請數失敗，首頁角標先不顯示', error)
    return 0
  }
}

// 用藥卡片同樣是輔助資訊（ADR-015）：讀取失敗時不顯示卡片，打卡與今日狀態照常可用
async function getPrescriptions(supabase: SupabaseClient, petId: string): Promise<Prescription[]> {
  try {
    return await listPrescriptions(supabase, petId)
  } catch (error) {
    console.error('讀取醫囑與用藥失敗，首頁先不顯示用藥卡片', error)
    return []
  }
}

// AI 回診前整理的入口只是輔助資訊：讀取失敗時當作還沒有摘要，首頁照常顯示
async function getLatestCareSummary(
  supabase: SupabaseClient,
  petId: string
): Promise<SavedCareSummary | null> {
  try {
    return await getCareSummary(supabase, petId)
  } catch (error) {
    console.error('[ai] 讀取照護摘要失敗，首頁入口先顯示為尚未產生', error)
    return null
  }
}

export default async function DashboardHomePage() {
  const { supabase, catProfile, userId } = await requireCatProfile()
  const [dailyCareLogs, pendingInvitationCount, prescriptions, careSummary] = await Promise.all([
    listDailyCareLogs(supabase, catProfile.id),
    getPendingInvitationCount(supabase, userId),
    getPrescriptions(supabase, catProfile.id),
    getLatestCareSummary(supabase, catProfile.id)
  ])

  return (
    <DashboardHomeClient
      catProfile={catProfile}
      dailyCareLogs={dailyCareLogs}
      pendingInvitationCount={pendingInvitationCount}
      prescriptions={prescriptions}
      careSummary={careSummary}
      serverToday={toTaipeiDateString(new Date())}
    />
  )
}
