import { notFound } from 'next/navigation'
import { z } from 'zod'

import { PageHeader } from '@/components/page-header'
import { getBloodTest } from '@/lib/data/blood-tests'
import { requireCatProfile } from '@/lib/require-cat-profile'

import { BloodTestForm } from '../../blood-test-form'
import { parseReportContext, reportHref } from '../../report-origin'

export default async function EditBloodTestPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{
    from?: string | string[]
    range?: string | string[]
    item?: string | string[]
  }>
}) {
  const { id } = await params
  // 返回與儲存後都回到這份報告的內頁，並保留報告內頁原本的返回位置（ADR-012）
  const backHref = reportHref(id, parseReportContext(await searchParams))
  const { supabase, catProfile } = await requireCatProfile()

  if (!z.string().uuid().safeParse(id).success) notFound()

  const bloodTest = await getBloodTest(supabase, id)
  // RLS 已經擋掉別人的貓，這裡再比對一次是避免網址帶到「自己有權限但不是目前這隻貓」的紀錄
  if (!bloodTest || bloodTest.petId !== catProfile.id) notFound()

  return (
    <div className="space-y-4">
      <PageHeader title="編輯血檢紀錄" backHref={backHref} />
      <BloodTestForm bloodTest={bloodTest} returnHref={backHref} />
    </div>
  )
}
