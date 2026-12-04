'use client'

import { useSearchParams } from 'next/navigation'

import { Button } from '@/components/ui/button'
import {
  getPeriodStartDate,
  parseRecordsPeriod,
  RECORDS_PERIOD_LABELS,
  RECORDS_PERIODS,
  type RecordsPeriod
} from '@/lib/records-period'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString, toTaipeiDateString } from '@/lib/utils'

// 紀錄詳細頁共用的時間篩選（ADR-009、ADR-012）。狀態以網址 ?range= 為準：重新整理、
// 從新增或編輯頁返回都保留。切換時只改網址、不重新向伺服器取資料（篩選在 client 端計算）

// serverToday 是伺服器端的台北日期：還沒取得裝置本地日期（SSR 與 hydration 首次渲染）時當作篩選基準，
// 避免先畫出全部資料再縮回去
export function useRecordsPeriod(serverToday: string) {
  const localTime = useLocalTime()
  const isLocalReady = localTime !== null
  const todayDate = isLocalReady ? toLocalDateString(new Date(localTime)) : serverToday
  const period = parseRecordsPeriod(useSearchParams().get('range'))
  const periodStart = getPeriodStartDate(period, todayDate)

  // replaceState：不在瀏覽紀錄多塞一筆，也不觸發伺服器重新渲染。
  // 保留網址上其他參數（例如從首頁進來的 ?from=home，ADR-016），重新整理後返回仍回到原本那一頁
  function changePeriod(nextPeriod: RecordsPeriod) {
    const params = new URLSearchParams(window.location.search)
    params.set('range', nextPeriod)
    window.history.replaceState(null, '', `?${params.toString()}`)
  }

  return { period, periodStart, changePeriod, todayDate, isLocalReady }
}

export function PeriodFilter({
  period,
  onChange
}: {
  period: RecordsPeriod
  onChange: (period: RecordsPeriod) => void
}) {
  return (
    <div role="group" aria-label="時間範圍" className="flex flex-wrap gap-2">
      {RECORDS_PERIODS.map((option) => (
        <Button
          key={option}
          size="sm"
          variant={option === period ? 'default' : 'outline'}
          aria-pressed={option === period}
          onClick={() => onChange(option)}
        >
          {RECORDS_PERIOD_LABELS[option]}
        </Button>
      ))}
    </div>
  )
}

// 期間內沒有資料、但更早有紀錄時，提供切到「全部」的捷徑
export function EmptyPeriod({
  label,
  period,
  onShowAll
}: {
  label: string
  period: RecordsPeriod
  onShowAll: () => void
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">這段期間沒有{label}。</p>
      {period !== 'all' && (
        <Button size="sm" variant="outline" onClick={onShowAll}>
          查看全部紀錄
        </Button>
      )}
    </div>
  )
}

// 血壓的日期與時間依裝置本地時間顯示。還沒取得本地時間時改用台北日期：伺服器的時區（例如 UTC）
// 和裝置不同，直接用本地時區算會讓深夜的紀錄落在不同日期，造成 hydration 不一致
export function localDateOf(iso: string, isLocalReady: boolean): string {
  const date = new Date(iso)
  return isLocalReady ? toLocalDateString(date) : toTaipeiDateString(date)
}

export function formatLocalDateTime(iso: string, isLocalReady: boolean): string {
  const date = localDateOf(iso, isLocalReady)
  if (!isLocalReady) return date
  const time = new Date(iso).toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
  return `${date} ${time}`
}
