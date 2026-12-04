import { PageHeader } from '@/components/page-header'
import { parseOrigin, withOrigin, type OriginParams } from '@/lib/navigation-origin'
import { PRESCRIPTIONS_HREF } from '@/lib/prescriptions'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { PrescriptionForm } from '../prescription-form'

export default async function NewPrescriptionPage({
  searchParams
}: {
  searchParams: Promise<OriginParams>
}) {
  // 回到清單時保留來源，清單的返回才會回到原本那一頁（ADR-016）
  const listHref = withOrigin(PRESCRIPTIONS_HREF, parseOrigin(await searchParams, ['home']))
  // 沒有貓咪資料時導向設定頁；這頁本身不需要讀資料
  await requireCatProfile()

  return (
    <div className="space-y-4">
      <PageHeader title="新增醫囑與用藥" backHref={listHref} />
      <PrescriptionForm listHref={listHref} />
    </div>
  )
}
