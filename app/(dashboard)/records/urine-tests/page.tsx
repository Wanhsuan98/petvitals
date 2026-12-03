import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listUrineTests } from '@/lib/data/urine-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { UrineTestsClient } from './urine-tests-client'

export default async function UrineTestsPage() {
  const { supabase, catProfile } = await requireCatProfile()
  const tests = await listUrineTests(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="尿檢"
        backHref="/records"
        action={
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href="/records/urine-tests/new">新增尿檢</Link>}
          />
        }
      />
      <UrineTestsClient tests={tests} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
