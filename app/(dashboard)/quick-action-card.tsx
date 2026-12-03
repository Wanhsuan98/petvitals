import Link from 'next/link'
import type { LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

// 色碼直接取自 Sleek 產出的首頁設計（見 app/globals.css 開頭的說明），
// 每張捷徑卡一個專屬色調的圖示徽章，用來快速區分不同的操作
const TINT_STYLES = {
  terracotta: 'bg-[#F5E5D8] text-accent-text dark:bg-accent/20 dark:text-accent',
  gold: 'bg-[#F7EED5] text-[#8A6420] dark:bg-[#A77A28]/20 dark:text-[#E0BD73]'
} as const

// 首頁的低頻捷徑（新增血檢、回診報告）：一行圖示加標題，比主要的打卡按鈕小
export function QuickActionCard({
  href,
  icon: Icon,
  tint,
  title
}: {
  href: string
  icon: LucideIcon
  tint: keyof typeof TINT_STYLES
  title: string
}) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center gap-2.5 rounded-2xl bg-card p-3 text-sm font-semibold shadow-(--card-shadow) transition-transform active:scale-[0.98]"
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl',
          TINT_STYLES[tint]
        )}
      >
        <Icon className="size-5" aria-hidden="true" />
      </span>
      {title}
    </Link>
  )
}
