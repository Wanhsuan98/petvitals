import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listBloodTests } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { BloodTestsClient } from './blood-tests-client'

export default async function BloodTestsPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const bloodTests = await listBloodTests(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="血檢報告"
        backHref="/records"
        action={
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href="/records/new">新增血檢</Link>}
          />
        }
      />
      <BloodTestsClient bloodTests={bloodTests} irisStage={catProfile.irisStage} />
    </div>
  )
}
