'use client'

import { ChevronRight, Sparkles } from 'lucide-react'
import Link from 'next/link'

import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString, toTaipeiDateString } from '@/lib/utils'

import { formatShortDate } from './records/records-summary'

// 首頁的「AI 回診前整理」入口（ADR-018 修訂）：只放一列連結，不顯示 AI 內容、也不在首頁產生。
// 回診前整理一個月才看幾次，首頁要留給「今天做完了沒」；內容與產生都在回診報告
export function CareSummaryLink({
  href,
  generatedAt,
  questionCount
}: {
  href: string
  // 最近一次摘要的產生時間與問題數；還沒有摘要時為 undefined
  generatedAt: string | undefined
  questionCount: number
}) {
  const localTime = useLocalTime()
  // 取得裝置時間前用台北日期，避免 hydration 不一致
  const today =
    localTime === null ? toTaipeiDateString(new Date()) : toLocalDateString(new Date(localTime))
  const generatedDate =
    generatedAt &&
    (localTime === null
      ? toTaipeiDateString(new Date(generatedAt))
      : toLocalDateString(new Date(generatedAt)))

  return (
    <Link
      href={href}
      className="flex min-h-14 items-center gap-3 rounded-[18px] bg-card px-4 py-3 shadow-(--card-shadow) transition-colors hover:bg-secondary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
        <Sparkles className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">AI 回診前整理</span>
        <span className="block text-xs text-muted-foreground">
          {generatedDate
            ? `${formatShortDate(generatedDate, today)} 產生・${questionCount} 個可以問獸醫的問題`
            : '回診前把近 6 個月的紀錄整理成重點'}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}
