import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { originBackHref, parseOrigin, type OriginParams } from '@/lib/navigation-origin'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { WeightClient } from './weight-client'

// 從紀錄摘要或首頁的體重卡片進來，返回時回到原本那一頁（ADR-016）
export default async function WeightPage({
  searchParams
}: {
  searchParams: Promise<OriginParams>
}) {
  const backHref = originBackHref(parseOrigin(await searchParams, ['home']), '/records')
  const { supabase, catProfile } = await requireCatProfile()
  const dailyCareLogs = await listDailyCareLogs(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="體重 vs 輸液量"
        backHref={backHref}
        action={<Button size="sm" nativeButton={false} render={<Link href="/log">打卡</Link>} />}
      />
      <WeightClient dailyCareLogs={dailyCareLogs} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
