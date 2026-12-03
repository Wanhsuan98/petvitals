import { notFound } from 'next/navigation'
import { z } from 'zod'

import { PageHeader } from '@/components/page-header'
import { getBloodPressureReading } from '@/lib/data/blood-pressure'
import { parseRecordsPeriod } from '@/lib/records-period'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { BloodPressureForm } from '../../blood-pressure-form'

export default async function EditBloodPressurePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ range?: string | string[] }>
}) {
  const { id } = await params
  // 返回與儲存後都回到詳細頁原本的時間篩選。只接受合法的篩選值，不把網址參數原樣拼回去
  const { range } = await searchParams
  const recordsHref = `/records/blood-pressure?range=${parseRecordsPeriod(typeof range === 'string' ? range : null)}`
  const { supabase, catProfile } = await requireCatProfile()

  if (!z.string().uuid().safeParse(id).success) notFound()

  const reading = await getBloodPressureReading(supabase, id)
  // RLS 已經擋掉別人的貓，這裡再比對一次是避免網址帶到「自己有權限但不是目前這隻貓」的紀錄
  if (!reading || reading.petId !== catProfile.id) notFound()

  return (
    <div className="space-y-4">
      <PageHeader title="編輯血壓紀錄" backHref={recordsHref} />
      <BloodPressureForm reading={reading} returnHref={recordsHref} />
    </div>
  )
}
