'use client'

import Link from 'next/link'

import { RecordList, RecordRowLink } from '@/components/record-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  formatPrescriptionPeriod,
  groupPrescriptions,
  PRESCRIPTION_KIND_LABELS,
  PRESCRIPTION_STATUS_LABELS
} from '@/lib/prescriptions'
import type { Prescription } from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString } from '@/lib/utils'

function PrescriptionRow({
  item,
  isUpcoming,
  originQuery
}: {
  item: Prescription
  isUpcoming: boolean
  originQuery: string
}) {
  const period = formatPrescriptionPeriod(item)
  return (
    <RecordRowLink href={`/settings/prescriptions/${item.id}/edit${originQuery}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold">{item.name}</span>
        <Badge variant="secondary">{PRESCRIPTION_KIND_LABELS[item.kind]}</Badge>
        {isUpcoming && <Badge variant="outline">{PRESCRIPTION_STATUS_LABELS.UPCOMING}</Badge>}
      </div>
      {item.dosage && <p className="text-sm">{item.dosage}</p>}
      {period && <p className="text-xs text-muted-foreground tabular-nums">{period}</p>}
    </RecordRowLink>
  )
}

// 使用中與尚未開始放在上方，已停用放在下方保留歷史。
// 狀態依裝置本地日期判斷；伺服器渲染時用台北日期，避免 hydration 前後分組不同
export function PrescriptionList({
  prescriptions,
  serverToday,
  originQuery = ''
}: {
  prescriptions: Prescription[]
  serverToday: string
  // 從首頁進來時是「?from=home」，帶到新增與編輯頁（ADR-016）
  originQuery?: string
}) {
  const localTime = useLocalTime()
  const todayDate = localTime === null ? serverToday : toLocalDateString(new Date(localTime))
  const { active, upcoming, stopped } = groupPrescriptions(prescriptions, todayDate)
  const current = [...active, ...upcoming]

  if (prescriptions.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          還沒有記錄任何醫囑或用藥。可以記下獸醫開的藥物、處方飼料與其他照護指示，回診報告會列出目前使用中的項目。
        </p>
        <Button
          size="sm"
          nativeButton={false}
          render={<Link href={`/settings/prescriptions/new${originQuery}`}>新增第一個項目</Link>}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        這裡只是記錄，App 不會檢查劑量。用藥與飲食請依獸醫師指示，有疑問請和獸醫師確認。
      </p>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground">使用中（{current.length}）</h2>
        {current.length === 0 ? (
          <p className="text-sm text-muted-foreground">目前沒有使用中的項目。</p>
        ) : (
          <RecordList>
            {current.map((item) => (
              <PrescriptionRow
                key={item.id}
                item={item}
                isUpcoming={upcoming.includes(item)}
                originQuery={originQuery}
              />
            ))}
          </RecordList>
        )}
      </section>

      {stopped.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">已停用（{stopped.length}）</h2>
          <RecordList>
            {stopped.map((item) => (
              <PrescriptionRow
                key={item.id}
                item={item}
                isUpcoming={false}
                originQuery={originQuery}
              />
            ))}
          </RecordList>
        </section>
      )}
    </div>
  )
}
