import { PageHeader } from '@/components/page-header'
import { parseRecordsPeriod } from '@/lib/records-period'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { UrineTestForm } from '../urine-test-form'

export default async function NewUrineTestPage({
  searchParams
}: {
  searchParams: Promise<{ range?: string | string[] }>
}) {
  // 沒有貓咪資料時導向設定頁；這頁本身不需要讀資料
  await requireCatProfile()
  // 返回與儲存後都回到詳細頁原本的時間篩選，只接受合法的篩選值
  const { range } = await searchParams
  const recordsHref = `/records/urine-tests?range=${parseRecordsPeriod(typeof range === 'string' ? range : null)}`

  return (
    <div className="space-y-4">
      <PageHeader title="新增尿檢紀錄" backHref={recordsHref} />
      <UrineTestForm returnHref={recordsHref} />
    </div>
  )
}
