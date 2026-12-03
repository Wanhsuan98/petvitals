import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

// 依打卡頁版面（ADR-013）：標題與日期、今日進度、兩欄並排的表單、今日紀錄
export default function LogPageLoading() {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-4 w-28" />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Skeleton className="h-[76px] rounded-[14px]" />
        <Skeleton className="h-[76px] rounded-[14px]" />
      </div>

      <Card>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-[72px]" />
            <Skeleton className="h-[72px]" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-[72px]" />
            <Skeleton className="h-[72px]" />
          </div>
          <Skeleton className="h-[72px] w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-full" />
        </CardContent>
      </Card>

      <Skeleton className="h-14 w-full rounded-2xl" />
    </div>
  )
}
