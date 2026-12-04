import { PageHeader } from '@/components/page-header'
import { listBloodTests } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { NewBloodTestLink } from '../new-blood-test-link'
import { PhosphorusClient } from './phosphorus-client'

export default async function PhosphorusPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const bloodTests = await listBloodTests(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="血磷"
        backHref="/records"
        action={<NewBloodTestLink from="phosphorus" />}
      />
      <PhosphorusClient
        bloodTests={bloodTests}
        irisStage={catProfile.irisStage}
        serverToday={toTaipeiDateString(new Date())}
      />
    </div>
  )
}
