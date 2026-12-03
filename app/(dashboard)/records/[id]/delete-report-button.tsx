'use client'

import { useRouter } from 'next/navigation'

import { ConfirmDeleteButton } from '@/components/confirm-delete-button'

import { deleteBloodTestAction } from '../actions'

// 報告內頁的刪除：刪除後這一頁已經沒有內容，回到點進來的那一頁（預設是血檢報告清單）
export function DeleteReportButton({
  id,
  testDate,
  returnHref
}: {
  id: string
  testDate: string
  returnHref: string
}) {
  const router = useRouter()
  return (
    <ConfirmDeleteButton
      itemLabel={`${testDate} 的血檢紀錄`}
      onDelete={() => deleteBloodTestAction({ status: 'idle' }, id)}
      onDeleted={() => router.push(returnHref)}
    />
  )
}
