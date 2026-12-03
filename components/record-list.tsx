import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

// 紀錄清單（紀錄詳細頁、血檢報告清單、打卡頁的今日紀錄）共用的列表樣式（ADR-012）

// 清單的一列：整列可點，右側箭頭。點擊範圍至少 56px 高，手機上好按。
// 不加 aria-label：它會取代連結內容，報讀器就只念得到日期、念不到這一列的數值；
// 每一列的內容本身都有日期，足以分辨
export function RecordRowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li className="border-b last:border-b-0">
      <Link
        href={href}
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/60"
      >
        <div className="min-w-0 flex-1 space-y-1">{children}</div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  )
}

export function RecordList({ children }: { children: ReactNode }) {
  return <ul className="overflow-hidden rounded-2xl border bg-card">{children}</ul>
}
