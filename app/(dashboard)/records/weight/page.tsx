import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { WeightClient } from './weight-client'

export default async function WeightPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const dailyCareLogs = await listDailyCareLogs(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="體重 vs 輸液量"
        backHref="/records"
        action={<Button size="sm" nativeButton={false} render={<Link href="/log">打卡</Link>} />}
      />
      <WeightClient dailyCareLogs={dailyCareLogs} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
