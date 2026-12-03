import Link from 'next/link'

import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listBloodPressureReadings } from '@/lib/data/blood-pressure'
import { requireCatProfile } from '@/lib/require-cat-profile'
import { toTaipeiDateString } from '@/lib/utils'

import { BloodPressureClient } from './blood-pressure-client'

export default async function BloodPressurePage() {
  const { supabase, catProfile } = await requireCatProfile()
  const readings = await listBloodPressureReadings(supabase, catProfile.id)

  return (
    <div className="space-y-4">
      <PageHeader
        title="血壓"
        backHref="/records"
        action={
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href="/records/blood-pressure/new">新增血壓</Link>}
          />
        }
      />
      <BloodPressureClient readings={readings} serverToday={toTaipeiDateString(new Date())} />
    </div>
  )
}
