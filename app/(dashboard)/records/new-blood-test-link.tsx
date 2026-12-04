'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { withOrigin, type NavigationOrigin } from '@/lib/navigation-origin'
import { parseRecordsPeriod } from '@/lib/records-period'

// 腎指標、血磷、其他血檢項目詳細頁右上角的「新增血檢」（ADR-016）：帶上來源與目前的時間篩選，
// 返回與儲存後回到原本那一頁。篩選只改網址不重新渲染伺服器元件，所以在 client 端讀網址
export function NewBloodTestLink({
  from
}: {
  from: Extract<NavigationOrigin, 'kidney' | 'phosphorus' | 'analytes'>
}) {
  const range = parseRecordsPeriod(useSearchParams().get('range'))
  return (
    <Button
      size="sm"
      nativeButton={false}
      render={<Link href={withOrigin('/records/new', { from, range })}>新增血檢</Link>}
    />
  )
}
