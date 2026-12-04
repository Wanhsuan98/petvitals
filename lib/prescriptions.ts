import type { Prescription, PrescriptionKind } from '@/lib/schemas'

// 醫囑與用藥的顯示規則（ADR-015，見 docs/03-domain-logic/prescription-status.md）

// 清單頁的網址。放在這裡而不是表單元件：從 'use client' 檔案匯出的常數，伺服器元件拿到的不是字串
export const PRESCRIPTIONS_HREF = '/settings/prescriptions'

export const PRESCRIPTION_KIND_LABELS: Record<PrescriptionKind, string> = {
  MEDICATION: '藥物',
  PRESCRIPTION_DIET: '處方飼料',
  OTHER: '其他'
}

export type PrescriptionStatus = 'UPCOMING' | 'ACTIVE' | 'STOPPED'

export const PRESCRIPTION_STATUS_LABELS: Record<PrescriptionStatus, string> = {
  UPCOMING: '尚未開始',
  ACTIVE: '使用中',
  STOPPED: '已停用'
}

// today 是裝置本地日期（YYYY-MM-DD）。停用日期當天還算使用中（最後一天仍有給藥），
// 開始日期晚於今天是「尚未開始」。沒填日期的一端視為沒有限制
export function getPrescriptionStatus(
  item: Pick<Prescription, 'startDate' | 'endDate'>,
  today: string
): PrescriptionStatus {
  if (item.endDate !== undefined && item.endDate < today) return 'STOPPED'
  if (item.startDate !== undefined && item.startDate > today) return 'UPCOMING'
  return 'ACTIVE'
}

// 「目前」的清單（設定頁上半部、回診報告）：使用中在前，尚未開始在後；
// 各自依開始日期由舊到新，沒填開始日期的排最前面（通常是很久以前就開始的長期用藥），同日依名稱
function compareCurrent(a: Prescription, b: Prescription): number {
  return (
    (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.name.localeCompare(b.name, 'zh-TW')
  )
}

// 已停用：最近停用的在前
function compareStopped(a: Prescription, b: Prescription): number {
  return (b.endDate ?? '').localeCompare(a.endDate ?? '') || a.name.localeCompare(b.name, 'zh-TW')
}

export interface GroupedPrescriptions {
  active: Prescription[]
  upcoming: Prescription[]
  stopped: Prescription[]
}

export function groupPrescriptions(
  items: readonly Prescription[],
  today: string
): GroupedPrescriptions {
  const groups: GroupedPrescriptions = { active: [], upcoming: [], stopped: [] }
  for (const item of items) {
    const status = getPrescriptionStatus(item, today)
    if (status === 'ACTIVE') groups.active.push(item)
    else if (status === 'UPCOMING') groups.upcoming.push(item)
    else groups.stopped.push(item)
  }
  groups.active.sort(compareCurrent)
  groups.upcoming.sort(compareCurrent)
  groups.stopped.sort(compareStopped)
  return groups
}

// 清單與報告共用的期間文字：「2026-11-01 起」「2026-11-01 ～ 2026-12-01」「～ 2026-12-01」
export function formatPrescriptionPeriod(
  item: Pick<Prescription, 'startDate' | 'endDate'>
): string {
  const { startDate, endDate } = item
  if (startDate && endDate) return `${startDate} ～ ${endDate}`
  if (startDate) return `${startDate} 起`
  if (endDate) return `～ ${endDate}`
  return ''
}
