import { ChevronRight, Pill } from 'lucide-react'
import Link from 'next/link'

import { withOrigin } from '@/lib/navigation-origin'
import { PRESCRIPTIONS_HREF } from '@/lib/prescriptions'
import type { Prescription } from '@/lib/schemas'

// 首頁的「目前用藥與飲食」（ADR-015）：讓照顧的人（特別是幫忙餵藥的協作者）一打開就知道現在給什麼、怎麼給。
// 清單幾週才變一次，所以做小：最多列 3 項、名稱加劑量，點整張卡進清單頁（返回時回首頁，ADR-016）。
// 沒有使用中的項目時不顯示
export const HOME_PRESCRIPTION_LIMIT = 3

export function CurrentPrescriptionsCard({
  activePrescriptions
}: {
  activePrescriptions: readonly Prescription[]
}) {
  if (activePrescriptions.length === 0) return null
  const shown = activePrescriptions.slice(0, HOME_PRESCRIPTION_LIMIT)
  const hiddenCount = activePrescriptions.length - shown.length

  return (
    <Link
      href={withOrigin(PRESCRIPTIONS_HREF, { from: 'home' })}
      className="flex items-center gap-3 rounded-[18px] bg-card p-4 shadow-(--card-shadow) transition-colors hover:bg-secondary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-1.5 font-semibold">
            <Pill className="size-4 text-[#8A4A26]" aria-hidden="true" />
            目前用藥與飲食
          </span>
          <span className="text-xs text-muted-foreground">共 {activePrescriptions.length} 項</span>
        </div>
        <ul className="space-y-1">
          {shown.map((item) => (
            <li key={item.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{item.name}</span>
              {item.dosage && <span className="text-muted-foreground">{item.dosage}</span>}
            </li>
          ))}
        </ul>
        {hiddenCount > 0 && <p className="text-xs text-muted-foreground">還有 {hiddenCount} 項</p>}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}
