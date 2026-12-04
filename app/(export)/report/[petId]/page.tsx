import { redirect } from 'next/navigation'

import { listBloodPressureReadings } from '@/lib/data/blood-pressure'
import { listBloodTests } from '@/lib/data/blood-tests'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { listUrineTests } from '@/lib/data/urine-tests'
import { parseReportPeriod } from '@/lib/report-period'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { ReportView } from './report-view'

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

  const [dailyCareLogs, bloodTests, bloodPressureReadings, urineTests] = await Promise.all([
    listDailyCareLogs(supabase, catProfile.id),
    listBloodTests(supabase, catProfile.id),
    listBloodPressureReadings(supabase, catProfile.id),
    listUrineTests(supabase, catProfile.id)
  ])

  return (
    <ReportView
      catProfile={catProfile}
      dailyCareLogs={dailyCareLogs}
      bloodTests={bloodTests}
      bloodPressureReadings={bloodPressureReadings}
      urineTests={urineTests}
      serverToday={toTaipeiDateString(new Date())}
      initialPeriod={parseReportPeriod(range)}
    />
  )
}
