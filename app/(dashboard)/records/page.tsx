import { listBloodPressureReadings } from '@/lib/data/blood-pressure'
import { listBloodTests } from '@/lib/data/blood-tests'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { listUrineTests } from '@/lib/data/urine-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { RecordsSummary } from './records-summary'

export default async function RecordsPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const [dailyCareLogs, bloodTests, bloodPressureReadings, urineTests] = await Promise.all([
    listDailyCareLogs(supabase, catProfile.id),
    listBloodTests(supabase, catProfile.id),
    listBloodPressureReadings(supabase, catProfile.id),
    listUrineTests(supabase, catProfile.id)
  ])

  return (
    <RecordsSummary
      catProfile={catProfile}
      dailyCareLogs={dailyCareLogs}
      bloodTests={bloodTests}
      bloodPressureReadings={bloodPressureReadings}
      urineTests={urineTests}
      serverToday={toTaipeiDateString(new Date())}
    />
  )
}
