import { groupDailyCareLogsByDate } from '@/lib/clinical'
import type { DailyCareLog } from '@/lib/schemas'
import { toLocalDateString } from '@/lib/utils'

// 首頁體重卡片的窗口，和體重下滑警報一致（含今天共 7 個日曆日）
export const WEIGHT_TREND_WINDOW_DAYS = 7

export interface RecentWeightSummary {
  // 最近一次有量體重的日期與數值，不限 7 天內：體重不一定每天量，太久沒量時卡片仍顯示上次的數值與日期
  latest: { date: string; weightKg: number } | null
  // 7 天內每天最後一筆體重，由舊到新
  trend: number[]
  // 7 天內第一天到最後一天的變化（kg），7 天內少於 2 天有量體重時為 null
  changeKg: number | null
}

// todayDate 是裝置本地日期；還沒取得（SSR 與 hydration 首次渲染）時傳空字串，只算 latest
export function summarizeRecentWeight(
  logs: readonly DailyCareLog[],
  todayDate: string
): RecentWeightSummary {
  const weighed = groupDailyCareLogsByDate([...logs]).flatMap((point) =>
    point.weightKg === undefined ? [] : [{ date: point.date, weightKg: point.weightKg }]
  )
  const latest = weighed.at(-1) ?? null
  if (!todayDate) return { latest, trend: [], changeKg: null }

  const cutoffDate = new Date(`${todayDate}T00:00:00`)
  cutoffDate.setDate(cutoffDate.getDate() - (WEIGHT_TREND_WINDOW_DAYS - 1))
  const cutoff = toLocalDateString(cutoffDate)
  const trend = weighed
    .filter((point) => point.date >= cutoff && point.date <= todayDate)
    .map((point) => point.weightKg)
  const first = trend.at(0)
  const last = trend.at(-1)
  const changeKg =
    trend.length >= 2 && first !== undefined && last !== undefined
      ? Math.round((last - first) * 100) / 100
      : null
  return { latest, trend, changeKg }
}

export function formatWeightChange(changeKg: number): string {
  if (changeKg === 0) return '7 天內持平'
  return `7 天內 ${changeKg > 0 ? '+' : '−'}${Math.abs(changeKg)} kg`
}
