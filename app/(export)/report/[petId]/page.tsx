import type { SupabaseClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'

import { listBloodPressureReadings } from '@/lib/data/blood-pressure'
import { listBloodTests } from '@/lib/data/blood-tests'
import { loadCareSummaryView } from '@/lib/data/care-summary-view'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { listPrescriptions } from '@/lib/data/prescriptions'
import { listUrineTests } from '@/lib/data/urine-tests'
import { parseReportPeriod } from '@/lib/report-period'
import { requireCatProfile } from '@/lib/require-cat-profile'
import type { Prescription } from '@/lib/schemas'
import { toTaipeiDateString } from '@/lib/utils'

import { ReportView } from './report-view'

// 用藥清單讀不到時不讓整份報告失敗，也不能靜默不顯示（看起來像「沒有用藥」會誤導獸醫）：
// 回傳 null，報告在那一區顯示讀取失敗（ADR-015）
async function getPrescriptionsOrNull(
  supabase: SupabaseClient,
  petId: string
): Promise<Prescription[] | null> {
  try {
    return await listPrescriptions(supabase, petId)
  } catch (error) {
    console.error('讀取醫囑與用藥失敗，報告的用藥區塊改顯示讀取失敗', error)
    return null
  }
}

// 報告頁的 AI 回診前整理可以直接產生摘要（Server Action），AI client 逾時 45 秒，留一點餘裕
export const maxDuration = 60

// 獸醫回診專用 A4 橫式列印佈局
export default async function ReportPage({
  params,
  searchParams
}: {
  params: Promise<{ petId: string }>
  searchParams: Promise<{ range?: string | string[] }>
}) {
  const [{ petId }, { range }] = await Promise.all([params, searchParams])
  const { supabase, catProfile } = await requireCatProfile()

  // 目前一位使用者僅對應一隻貓，網址帶的 petId 只會用來對齊正確的網址，不會拿去查詢別人的資料
  if (petId !== catProfile.id) {
    redirect(`/report/${catProfile.id}`)
  }

  const [dailyCareLogs, bloodTests, bloodPressureReadings, urineTests, prescriptions, careSummary] =
    await Promise.all([
      listDailyCareLogs(supabase, catProfile.id),
      listBloodTests(supabase, catProfile.id),
      listBloodPressureReadings(supabase, catProfile.id),
      listUrineTests(supabase, catProfile.id),
      getPrescriptionsOrNull(supabase, catProfile.id),
      loadCareSummaryView(supabase, catProfile.id)
    ])

  return (
    <ReportView
      catProfile={catProfile}
      dailyCareLogs={dailyCareLogs}
      bloodTests={bloodTests}
      bloodPressureReadings={bloodPressureReadings}
      urineTests={urineTests}
      prescriptions={prescriptions}
      careSummary={careSummary}
      serverToday={toTaipeiDateString(new Date())}
      initialPeriod={parseReportPeriod(range)}
    />
  )
}
