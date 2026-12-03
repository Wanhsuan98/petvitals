import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// 依「本地」年月日組出 YYYY-MM-DD，刻意不用 toISOString()（會先轉 UTC，在本地日期邊界附近可能跨日），
// 確保與 DailyCareLog.date（依裝置本地時區派生）採同一套日期定義比較，避免時區邊界誤判
export function toLocalDateString(d: Date): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// Asia/Taipei 的 YYYY-MM-DD。MVP 只支援台北單一時區：伺服器（Vercel 為 UTC）需要「今天」時用這個，
// 例如 cron 判斷提醒日期、紀錄頁在還沒取得裝置本地日期前的篩選基準
export function toTaipeiDateString(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' })
}

// YYYY-MM-DD → 「12 月 3 日 星期四」（首頁與打卡頁的日期標題）。只用日期本身計算，不受時區影響
export function formatDateWithWeekday(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('zh-TW', {
    weekday: 'long',
    timeZone: 'UTC'
  })
  return `${month} 月 ${day} 日 ${weekday}`
}
