import { ChevronRight, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

// 設定頁的分組清單（ADR-015）：手機 App 常見的「分組標題＋整列可點」樣式，
// 照護相關的入口不再藏在貓咪資料表單下面

export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2" aria-labelledby={`settings-group-${title}`}>
      <h2
        id={`settings-group-${title}`}
        className="px-1 text-xs font-semibold tracking-wide text-muted-foreground"
      >
        {title}
      </h2>
      <ul className="overflow-hidden rounded-2xl bg-card shadow-(--card-shadow)">{children}</ul>
    </section>
  )
}

export function SettingsRow({
  href,
  icon: Icon,
  iconClassName,
  label,
  detail
}: {
  href: string
  icon: LucideIcon
  // 圖示底色與前景色，各列用不同色系方便辨認
  iconClassName: string
  label: string
  detail?: string
}) {
  return (
    <li className="border-b last:border-b-0">
      <Link
        href={href}
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconClassName}`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <span className="flex-1 text-sm font-semibold">{label}</span>
        {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  )
}
