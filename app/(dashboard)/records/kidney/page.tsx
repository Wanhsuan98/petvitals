import { PageHeader } from '@/components/page-header'
import { listBloodTests } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { NewBloodTestLink } from '../new-blood-test-link'
import { KidneyClient } from './kidney-client'

export default async function KidneyPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const bloodTests = await listBloodTests(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader title="腎指標" backHref="/records" action={<NewBloodTestLink from="kidney" />} />
      <KidneyClient bloodTests={bloodTests} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
