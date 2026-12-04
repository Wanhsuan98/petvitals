import { notFound } from 'next/navigation'
import { z } from 'zod'

import { PageHeader } from '@/components/page-header'
import { getPrescription } from '@/lib/data/prescriptions'
import { parseOrigin, withOrigin, type OriginParams } from '@/lib/navigation-origin'
import { PRESCRIPTIONS_HREF } from '@/lib/prescriptions'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { PrescriptionForm } from '../../prescription-form'

export default async function EditPrescriptionPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<OriginParams>
}) {
  const { id } = await params
  // 回到清單時保留來源，清單的返回才會回到原本那一頁（ADR-016）
  const listHref = withOrigin(PRESCRIPTIONS_HREF, parseOrigin(await searchParams, ['home']))
  const { supabase, catProfile } = await requireCatProfile()

  if (!z.string().uuid().safeParse(id).success) notFound()

  const prescription = await getPrescription(supabase, id)
  // RLS 已經擋掉別人的貓，這裡再比對一次是避免網址帶到「自己有權限但不是目前這隻貓」的項目
  if (!prescription || prescription.petId !== catProfile.id) notFound()

  return (
    <div className="space-y-4">
      <PageHeader title="編輯醫囑與用藥" backHref={listHref} />
      <PrescriptionForm prescription={prescription} listHref={listHref} />
    </div>
  )
}
