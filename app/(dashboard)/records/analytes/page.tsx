import { PageHeader } from '@/components/page-header'
import { listBloodTests } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { NewBloodTestLink } from '../new-blood-test-link'
import { AnalytesClient } from './analytes-client'

// 其他血檢項目詳細頁（ADR-017）：BUN、HCT、電解質等，一張趨勢圖用選單切換項目
export default async function AnalytesPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const bloodTests = await listBloodTests(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="其他血檢項目"
        backHref="/records"
        action={<NewBloodTestLink from="analytes" />}
      />
      <AnalytesClient bloodTests={bloodTests} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
