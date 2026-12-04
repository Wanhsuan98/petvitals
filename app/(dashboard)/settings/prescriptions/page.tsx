import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listPrescriptions } from '@/lib/data/prescriptions'
import {
  originBackHref,
  originQuery,
  parseOrigin,
  withOrigin,
  type OriginParams
} from '@/lib/navigation-origin'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { PrescriptionList } from './prescription-list'

// 醫囑與用藥清單（ADR-015）：使用中、尚未開始、已停用三組，點一項進編輯頁。
// 從首頁的用藥卡片進來時，返回回首頁；來源一路帶到新增、編輯頁，儲存後回到清單仍記得（ADR-016）
export default async function PrescriptionsPage({
  searchParams
}: {
  searchParams: Promise<OriginParams>
}) {
  const origin = parseOrigin(await searchParams, ['home'])
  const { supabase, catProfile } = await requireCatProfile()
  const prescriptions = await listPrescriptions(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="醫囑與用藥"
        backHref={originBackHref(origin, '/settings')}
        action={
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href={withOrigin('/settings/prescriptions/new', origin)}>新增</Link>}
          />
        }
      />
      <PrescriptionList
        prescriptions={prescriptions}
        serverToday={toTaipeiDateString(new Date())}
        originQuery={originQuery(origin)}
      />
    </div>
  )
}
