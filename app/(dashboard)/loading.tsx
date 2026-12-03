import { Skeleton } from '@/components/ui/skeleton'

// 依首頁版面（ADR-013）：問候與日期、今日照護、體重卡片、兩張捷徑，載入完成時版面不跳動
export default function DashboardHomeLoading() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-28" />
        </div>
        <Skeleton className="size-11 rounded-full" />
      </div>

      <div className="space-y-4 rounded-[22px] bg-card p-4 pt-5 shadow-(--card-shadow)">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-[50px] w-full rounded-[14px]" />
      </div>

      <Skeleton className="h-20 w-full rounded-[18px]" />

      <div className="grid grid-cols-2 gap-2.5">
        <Skeleton className="h-14 rounded-2xl" />
        <Skeleton className="h-14 rounded-2xl" />
      </div>
    </div>
  )
}
